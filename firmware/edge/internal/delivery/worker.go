package delivery

import (
	"context"
	"errors"
	"log/slog"
	"math/rand/v2"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"netguard/edge/internal/upload"
)

type Publisher interface {
	Publish(context.Context, string, []byte) error
}
type Uploader interface {
	Send(context.Context, upload.File) (upload.Receipt, string, error)
}

type Worker struct {
	Store      *Store
	Publisher  Publisher
	Uploader   Uploader
	Logger     *slog.Logger
	RetryDelay func(int) time.Duration
}

func Backoff(attempt int) time.Duration {
	base := 2 * time.Second
	for i := 1; i < attempt && base < 30*time.Second; i++ {
		base *= 2
	}
	if base > 30*time.Second {
		base = 30 * time.Second
	}
	return base
}
func retryDelay(attempt int) time.Duration {
	base := Backoff(attempt)
	spread := base / 5
	d := base - spread + time.Duration(rand.Int64N(int64(spread*2)+1))
	if d > 30*time.Second {
		d = 30 * time.Second
	}
	return d
}

func transient(err error) bool {
	code := err.Error()
	if strings.HasPrefix(code, "EVIDENCE_HTTP_") {
		status, e := strconv.Atoi(strings.TrimPrefix(code, "EVIDENCE_HTTP_"))
		return e == nil && (status == 408 || status == 429 || status >= 500)
	}
	return code == "EVIDENCE_TRANSFER_UNCONFIRMED" || code == "EVIDENCE_FILE_READ_FAILED" || code == "MQTT_NOT_READY" || code == "MQTT_PUBLISH_UNCONFIRMED" || code == "MQTT_PUBLISH_TIMEOUT" || code == "MQTT_NO_MATCHING_SUBSCRIBERS" || code == "MQTT_NETWORK_ERROR"
}

func (w *Worker) Run(ctx context.Context) error {
	if w.Store == nil || w.Publisher == nil {
		return errors.New("OUTBOX_WORKER_CONFIG_INVALID")
	}
	for {
		if ctx.Err() != nil {
			return nil
		}
		r, delay := w.Store.next(time.Now())
		if r == nil {
			timer := time.NewTimer(delay)
			select {
			case <-ctx.Done():
				timer.Stop()
				return nil
			case <-w.Store.wake:
				timer.Stop()
			case <-timer.C:
			}
			continue
		}
		if e := w.step(ctx, r); e != nil {
			if ctx.Err() != nil {
				return nil
			}
			attempt := r.Attempts + 1
			wait := retryDelay(attempt)
			if w.RetryDelay != nil {
				wait = w.RetryDelay(attempt)
			}
			if wait < time.Millisecond || wait > 30*time.Second {
				return errors.New("OUTBOX_RETRY_INVALID")
			}
			retry := transient(e)
			if saveErr := w.Store.update(r.ExecutionID, func(current *record) error {
				current.Attempts = attempt
				if retry {
					current.NextAttempt = time.Now().Add(wait)
				} else {
					current.Blocked = e.Error()
				}
				return nil
			}); saveErr != nil {
				return saveErr
			}
			if w.Logger != nil {
				w.Logger.Warn("outbox_delivery_pending", "execution_id", r.ExecutionID, "code", e.Error(), "retry", retry, "attempt", attempt, "delay_ms", wait.Milliseconds())
			}
		}
	}
}

func (w *Worker) reset(r *record, fn func(*record) error) error {
	return w.Store.update(r.ExecutionID, func(c *record) error {
		if e := fn(c); e != nil {
			return e
		}
		c.Attempts = 0
		c.NextAttempt = time.Time{}
		c.Blocked = ""
		return nil
	})
}

func (w *Worker) step(ctx context.Context, r *record) error {
	if r.Cursor < len(r.Events) {
		m := r.Events[r.Cursor]
		op, cancel := context.WithTimeout(ctx, 5*time.Second)
		e := w.Publisher.Publish(op, m.Topic, m.Payload)
		cancel()
		if e != nil {
			return e
		}
		return w.reset(r, func(c *record) error {
			if c.Cursor != r.Cursor {
				return errors.New("OUTBOX_CURSOR_CONFLICT")
			}
			c.Cursor++
			return nil
		})
	}
	if a := r.Evidence; a != nil && a.Receipt == nil {
		if a.Failure != "" {
			return errors.New(a.Failure)
		}
		if w.Uploader == nil {
			return errors.New("EVIDENCE_UPLOADER_UNAVAILABLE")
		}
		f, e := os.CreateTemp(w.Store.options.Directory, ".tmp-upload-"+r.ExecutionID+"-*.pcap")
		if e != nil {
			return errors.New("OUTBOX_STAGE_FAILED")
		}
		name := f.Name()
		defer os.Remove(name)
		_, e = f.Write(a.Data)
		if e == nil {
			e = f.Sync()
		}
		ce := f.Close()
		if e != nil || ce != nil {
			return errors.New("OUTBOX_STAGE_FAILED")
		}
		op, cancel := context.WithTimeout(ctx, upload.DeliveryTimeout)
		receipt, hash, e := w.Uploader.Send(op, upload.File{Path: name, Size: a.Size, NodeID: w.Store.options.NodeID, ExecutionID: r.ExecutionID})
		cancel()
		if e != nil {
			return e
		}
		if hash != a.SHA256 || receipt.SHA256 != a.SHA256 || receipt.NodeID != w.Store.options.NodeID || receipt.ExecutionID != r.ExecutionID || receipt.Size != a.Size || receipt.Status != "VERIFIED" || receipt.MIME != upload.MIME || !idPattern.MatchString(receipt.ID) {
			return errors.New("EVIDENCE_CONFIRMATION_MISMATCH")
		}
		if e = w.reset(r, func(c *record) error {
			if c.Evidence == nil {
				return errors.New("OUTBOX_EVIDENCE_MISSING")
			}
			c.Evidence.Receipt = &receipt
			c.Evidence.Data = nil
			return nil
		}); e != nil {
			return e
		}
		// Ownership is transferred only after a valid, durably recorded receipt.
		w.cleanupOriginal(r)
		if w.Logger != nil {
			w.Logger.Info("outbox_evidence_confirmed", "execution_id", r.ExecutionID, "evidence_id", receipt.ID, "sha256", a.SHA256, "bytes", a.Size)
		}
		return nil
	}
	if r.Final != nil && !r.FinalAck {
		op, cancel := context.WithTimeout(ctx, 5*time.Second)
		e := w.Publisher.Publish(op, r.Final.Topic, r.Final.Payload)
		cancel()
		if e != nil {
			return e
		}
		return w.reset(r, func(c *record) error { c.FinalAck = true; return nil })
	}
	if r.Evidence != nil && r.Evidence.Receipt != nil {
		w.cleanupOriginal(r)
	}
	if e := w.reset(r, func(c *record) error { c.Delivered = true; c.Events = nil; c.Cursor = 0; c.Final = nil; return nil }); e != nil {
		return e
	}
	if w.Logger != nil {
		stats := w.Store.Stats()
		w.Logger.Info("outbox_delivered", "execution_id", r.ExecutionID, "pending", stats.Pending, "bytes", stats.Bytes)
	}
	return nil
}

func (w *Worker) cleanupOriginal(r *record) {
	a := r.Evidence
	if a == nil || w.Store.options.CaptureDirectory == "" {
		return
	}
	base, e := filepath.Abs(w.Store.options.CaptureDirectory)
	if e != nil {
		return
	}
	rel, e := filepath.Rel(base, a.Source)
	if e != nil || rel == "." || rel == ".." || filepath.IsAbs(rel) || strings.HasPrefix(rel, ".."+string(os.PathSeparator)) {
		return
	}
	if _, e = os.Lstat(a.Source); errors.Is(e, os.ErrNotExist) {
		return
	}
	_, hash, e := upload.Snapshot(upload.File{Path: a.Source, Size: a.Size, NodeID: w.Store.options.NodeID, ExecutionID: r.ExecutionID})
	if e == nil && hash == a.SHA256 {
		e = os.Remove(a.Source)
	} else if e == nil {
		e = errors.New("LOCAL_CAPTURE_CHANGED")
	}
	if e != nil && w.Logger != nil {
		w.Logger.Warn("outbox_capture_cleanup_pending", "execution_id", r.ExecutionID, "code", "LOCAL_CLEANUP_FAILED")
	}
}
