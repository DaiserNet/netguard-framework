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
const shutdownPublishTimeout = 2 * time.Second

const canceledCode = "EXECUTION_CANCELED"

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
	queue     chan commands.Command
	admission sync.Mutex      // serializes Submit and closes admission before draining
	stopped   bool            // guarded by admission
	runDone   <-chan struct{} // guarded by admission
	mu        sync.Mutex
	seen      map[string]entry
	errors    chan error
	failed    atomic.Bool
	started   atomic.Bool
}

func New(nodeID string, policy commands.Policy, capacity int, pub Publisher, run ExecuteFunc, logger *slog.Logger) *Executor {
	return &Executor{NodeID: nodeID, Policy: policy, Publisher: pub, Execute: run, Logger: logger, queue: make(chan commands.Command, capacity), seen: map[string]entry{}, errors: make(chan error, 1)}
}

func (e *Executor) Failures() <-chan error { return e.errors }
func (e *Executor) fail(err error) {
	if e.failed.CompareAndSwap(false, true) {
		e.errors <- err
	}
}

func (e *Executor) Submit(ctx context.Context, data []byte) error {
	e.admission.Lock()
	defer e.admission.Unlock()
	if e.stopped {
		return errors.New("EXECUTOR_STOPPED")
	}
	select {
	case <-e.runDone:
		return errors.New("EXECUTOR_STOPPED")
	default:
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	if e.failed.Load() {
		return errors.New("EXECUTION_STORAGE_FAILED")
	}
	c, err := commands.Parse(data)
	// Exact redeliveries of a previously accepted command remain duplicates
	// after expiry/restart; they never open a socket again.
	if err == nil && e.Durable != nil && c.NodeID == e.NodeID {
		duplicate, checkErr := e.Durable.Check(c)
		if checkErr != nil {
			if checkErr.Error() == "COMMAND_ID_CONFLICT" {
				e.reject(ctx, data, checkErr.Error())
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
		e.reject(ctx, data, err.Error())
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
			e.reject(ctx, data, err.Error())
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
		e.reject(ctx, data, err.Error())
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
	// Only Submit can add to the queue and admission is held until the send.
	// The consumer can free capacity while RECEIVED is recorded.
	full := len(e.queue) == cap(e.queue)
	item := entry{until: expires.Add(time.Hour), executionID: c.ExecutionID, active: !full}
	e.seen[commandKey] = item
	e.seen[executionKey] = item
	e.mu.Unlock()
	if full {
		err = errors.New("COMMAND_QUEUE_FULL")
		e.abort(ctx, c, "REJECTED", err.Error())
		return err
	}
	// Record RECEIVED before handing the job to the worker. An accepted durable
	// command still gets its lifecycle events if shutdown begins during Submit.
	e.event(e.progressContext(ctx), c, "RECEIVED", "")
	e.transition(c, "QUEUED", "")
	e.queue <- c
	return nil
}

func (e *Executor) Reject(ctx context.Context, data []byte, code string) {
	e.admission.Lock()
	defer e.admission.Unlock()
	if !e.stopped {
		e.reject(ctx, data, code)
	}
}

func (e *Executor) reject(ctx context.Context, data []byte, code string) {
	id := commands.Correlation(data)
	e.Logger.Warn("command_rejected", "code", code, "execution_id", id)
	e.mu.Lock()
	_, known := e.seen["e:"+id]
	e.mu.Unlock()
	if id != "" && !known {
		e.event(ctx, commands.Command{ExecutionID: id, NodeID: e.NodeID}, "ERROR", code)
	}
}

func (e *Executor) Run(ctx context.Context) {
	if !e.started.CompareAndSwap(false, true) {
		return
	}
	e.admission.Lock()
	e.runDone = ctx.Done()
	e.admission.Unlock()
	defer e.shutdown(ctx)
	for ctx.Err() == nil && !e.failed.Load() {
		select {
		case <-ctx.Done():
			return
		case c := <-e.queue:
			e.runOne(ctx, c)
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
		if e.Durable != nil && err.Error() != "OUTBOX_CAPACITY_REACHED" && !errors.Is(err, context.Canceled) && !errors.Is(err, context.DeadlineExceeded) {
			e.fail(err)
		}
	}
}
