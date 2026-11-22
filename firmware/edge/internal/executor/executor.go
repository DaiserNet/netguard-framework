// Package executor admits bounded, deduplicated commands and runs one vector at
// a time. An optional durable journal preserves delivery and restart deduplication.
package executor

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"sync"
	"sync/atomic"
	"time"

	"netguard/edge/internal/commands"
	"netguard/edge/internal/vectors"
)

const MaxDedupeEntries = 2048

type Publisher interface {
	Publish(context.Context, string, []byte) error
}
type ExecuteFunc func(context.Context, commands.Command) vectors.Result

type Journal interface {
	Check(commands.Command) (bool, error)
	Accept(commands.Command) error
	Begin(commands.Command) error
	Abort(commands.Command, string) error
	Complete(commands.Command, vectors.Result) error
	Pending() bool
}
type admission struct {
	command  commands.Command
	accepted chan struct{}
}
type entry struct {
	until       time.Time
	executionID string
	active      bool
}
type Executor struct {
	NodeID    string
	Policy    commands.Policy
	Publisher Publisher
	Execute   ExecuteFunc
	Complete  func(context.Context, commands.Command, vectors.Result) vectors.Result
	Logger    *slog.Logger
	Durable   Journal
	queue     chan admission
	mu        sync.Mutex
	seen      map[string]entry
	errors    chan error
	failed    atomic.Bool
}

func New(nodeID string, policy commands.Policy, capacity int, pub Publisher, run ExecuteFunc, logger *slog.Logger) *Executor {
	return &Executor{NodeID: nodeID, Policy: policy, Publisher: pub, Execute: run, Logger: logger, queue: make(chan admission, capacity), seen: map[string]entry{}, errors: make(chan error, 1)}
}

func (e *Executor) Failures() <-chan error { return e.errors }
func (e *Executor) fail(err error) {
	if e.failed.CompareAndSwap(false, true) {
		e.errors <- err
	}
}

func (e *Executor) Submit(ctx context.Context, data []byte) error {
	c, err := commands.Parse(data)
	if e.failed.Load() {
		return errors.New("EXECUTION_STORAGE_FAILED")
	}
	// Exact redeliveries of a previously accepted command remain duplicates
	// after expiry/restart; they never open a socket again.
	if err == nil && e.Durable != nil && c.NodeID == e.NodeID {
		duplicate, checkErr := e.Durable.Check(c)
		if checkErr != nil {
			if checkErr.Error() == "COMMAND_ID_CONFLICT" {
				e.Reject(ctx, data, checkErr.Error())
			} else {
				e.fail(checkErr)
			}
			return checkErr
		}
		if duplicate {
			e.Logger.Info("command_duplicate_durable", "execution_id", c.ExecutionID)
			return nil
		}
	}
	if err == nil {
		err = e.Policy.Validate(c, e.NodeID, time.Now())
	}
	if err != nil {
		e.Reject(ctx, data, err.Error())
		return err
	}
	if err = ctx.Err(); err != nil {
		return err
	}
	now := time.Now()
	expires, _ := time.Parse(time.RFC3339Nano, c.Parameters.ExpiresAt)
	e.mu.Lock()
	for k, v := range e.seen {
		if !v.active && now.After(v.until) {
			delete(e.seen, k)
		}
	}
	commandKey := "c:" + c.Parameters.CommandID
	executionKey := "e:" + c.ExecutionID
	if prior, ok := e.seen[commandKey]; ok {
		e.mu.Unlock()
		if prior.executionID != c.ExecutionID {
			err = errors.New("COMMAND_ID_CONFLICT")
			e.Reject(ctx, data, err.Error())
			return err
		}
		e.Logger.Info("command_duplicate", "execution_id", c.ExecutionID)
		return nil
	}
	if _, ok := e.seen[executionKey]; ok {
		e.mu.Unlock()
		e.Logger.Info("execution_duplicate", "execution_id", c.ExecutionID)
		return nil
	}
	if len(e.seen)+2 > MaxDedupeEntries {
		e.mu.Unlock()
		err = errors.New("DEDUPE_CAPACITY_REACHED")
		e.Reject(ctx, data, err.Error())
		return err
	}
	if e.Durable != nil {
		if err = e.Durable.Accept(c); err != nil {
			e.mu.Unlock()
			if err.Error() == "OUTBOX_CAPACITY_REACHED" {
				e.Logger.Warn("command_storage_full", "execution_id", c.ExecutionID, "code", err.Error())
			} else {
				e.fail(err)
			}
			return err
		}
	}
	job := admission{c, make(chan struct{})}
	select {
	case e.queue <- job:
		item := entry{until: expires.Add(time.Hour), executionID: c.ExecutionID, active: true}
		e.seen[commandKey] = item
		e.seen[executionKey] = item
		e.mu.Unlock()
		// The worker waits for this gate so RUNNING cannot precede RECEIVED.
		e.event(ctx, c, "RECEIVED", "")
		close(job.accepted)
		return nil
	default:
		// A controlled rejection is terminal for this command in this process.
		// A later QoS1 redelivery must not execute an audit Backend saw as ERROR.
		item := entry{until: expires.Add(time.Hour), executionID: c.ExecutionID}
		e.seen[commandKey] = item
		e.seen[executionKey] = item
		e.mu.Unlock()
		err = errors.New("COMMAND_QUEUE_FULL")
		if e.Durable != nil {
			if abortErr := e.Durable.Abort(c, err.Error()); abortErr != nil {
				e.fail(abortErr)
			}
		} else {
			e.Reject(ctx, data, err.Error())
		}
		return err
	}
}

func (e *Executor) Reject(ctx context.Context, data []byte, code string) {
	id := commands.Correlation(data)
	e.Logger.Warn("command_rejected", "code", code, "execution_id", id)
	if id != "" {
		e.event(ctx, commands.Command{ExecutionID: id, NodeID: e.NodeID}, "ERROR", code)
	}
}

func (e *Executor) Run(ctx context.Context) {
	for {
		select {
		case <-ctx.Done():
			return
		case job := <-e.queue:
			select {
			case <-ctx.Done():
				return
			case <-job.accepted:
			}
			if ctx.Err() != nil {
				return
			}
			if e.failed.Load() {
				return
			}
			c := job.command
			if err := e.Policy.Validate(c, e.NodeID, time.Now()); err != nil {
				if e.Durable != nil {
					if abortErr := e.Durable.Abort(c, err.Error()); abortErr != nil {
						e.fail(abortErr)
						return
					}
				} else {
					e.event(ctx, c, "ERROR", err.Error())
				}
				e.finish(c)
				continue
			}
			if e.Durable != nil {
				if err := e.Durable.Begin(c); err != nil {
					e.fail(err)
					return
				}
			}
			deadline, _ := time.Parse(time.RFC3339Nano, c.Parameters.ExpiresAt)
			op, cancel := context.WithDeadline(ctx, deadline)
			e.event(op, c, "RUNNING", "")
			if op.Err() != nil || e.failed.Load() {
				cancel()
				if e.Durable != nil {
					if err := e.Durable.Abort(c, "COMMAND_EXPIRED"); err != nil {
						e.fail(err)
						return
					}
				} else {
					e.event(ctx, c, "ERROR", "COMMAND_EXPIRED")
				}
				e.finish(c)
				continue
			}
			result := e.Execute(op, c)
			cancel()
			if e.Durable != nil {
				if err := e.Durable.Complete(c, result); err != nil {
					e.fail(err)
					return
				}
			} else if e.Complete != nil {
				result = e.Complete(ctx, c, result)
			}
			// Network failures and certificate rejections are observations, not
			// admission errors. Backend computes COMPLETED/ERROR and PASS/FAIL.
			if e.Durable == nil {
				e.publish(ctx, "telemetry", result)
			}
			e.finish(c)
		}
	}
}

func (e *Executor) finish(c commands.Command) {
	e.mu.Lock()
	defer e.mu.Unlock()
	for _, k := range []string{"c:" + c.Parameters.CommandID, "e:" + c.ExecutionID} {
		v := e.seen[k]
		v.active = false
		e.seen[k] = v
	}
}

// Busy includes queued and running audits, and evidence delivery. It is used by
// heartbeat so main does not overwrite EXECUTING with an idle ACTIVE report.
func (e *Executor) Busy() bool {
	e.mu.Lock()
	for _, item := range e.seen {
		if item.active {
			e.mu.Unlock()
			return true
		}
	}
	e.mu.Unlock()
	if e.Durable != nil {
		return e.Durable.Pending()
	}
	return false
}
func (e *Executor) event(ctx context.Context, c commands.Command, status, code string) {
	payload := map[string]any{"executionId": c.ExecutionID, "nodeId": e.NodeID, "status": status, "timestamp": time.Now().UTC().Format(time.RFC3339Nano)}
	if c.Vector != "" {
		payload["vector"] = c.Vector
	}
	suffix := "result"
	if status == "ERROR" {
		suffix = "error"
		payload["errorCode"] = code
	}
	e.publish(ctx, suffix, payload)
}
func (e *Executor) publish(ctx context.Context, suffix string, payload any) {
	data, err := json.Marshal(payload)
	if err == nil {
		op, cancel := context.WithTimeout(ctx, 5*time.Second)
		defer cancel()
		err = e.Publisher.Publish(op, "netguard/nodes/"+e.NodeID+"/"+suffix, data)
	}
	if err != nil {
		e.Logger.Warn("execution_publish_unconfirmed", "channel", suffix)
		if e.Durable != nil && err.Error() != "OUTBOX_CAPACITY_REACHED" {
			e.fail(err)
		}
	}
}
