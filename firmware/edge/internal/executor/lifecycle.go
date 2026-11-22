package executor

import (
	"context"
	"errors"
	"time"

	"netguard/edge/internal/commands"
	"netguard/edge/internal/vectors"
)

func (e *Executor) runOne(ctx context.Context, c commands.Command) {
	defer e.finish(c)
	if e.failed.Load() {
		return // Outbox recovery handles an unfinished record after storage failure.
	}
	if ctx.Err() != nil {
		e.cancelQueued(ctx, c)
		return
	}
	if err := e.Policy.Validate(c, e.NodeID, time.Now()); err != nil {
		state := "REJECTED"
		if err.Error() == "COMMAND_EXPIRED" {
			state = "EXPIRED"
		}
		e.abort(ctx, c, state, err.Error())
		return
	}
	if e.Durable != nil {
		if err := e.Durable.Begin(c); err != nil {
			e.fail(err)
			return
		}
	}
	expiry, _ := time.Parse(time.RFC3339Nano, c.Parameters.ExpiresAt)
	admissionCtx, release := context.WithDeadline(ctx, expiry)
	defer release()
	if e.Durable != nil {
		// Keep progress and the terminal outcome ordered even during shutdown.
		e.event(e.progressContext(ctx), c, "RUNNING", "")
	} else {
		e.event(admissionCtx, c, "RUNNING", "")
	}
	if e.failed.Load() {
		return
	}
	if ctx.Err() != nil {
		e.cancelQueued(ctx, c)
		return
	}
	if !time.Now().Before(expiry) {
		e.abort(ctx, c, "EXPIRED", "COMMAND_EXPIRED")
		return
	}

	op, cancel := context.WithTimeout(admissionCtx, time.Duration(c.Parameters.TimeoutMS)*time.Millisecond)
	defer cancel()
	e.transition(c, "RUNNING", "")
	started := time.Now()
	result := e.Execute(op, c)
	measurementErr := op.Err()
	cancel()
	state := "COMPLETED"
	switch {
	case ctx.Err() != nil && errors.Is(measurementErr, ctx.Err()):
		setTerminalResult(&result, c, "ERROR", canceledCode, started)
		state = "CANCELED"
	case errors.Is(measurementErr, context.DeadlineExceeded):
		setTerminalResult(&result, c, "TIMEOUT", "EXECUTION_DEADLINE_EXCEEDED", started)
		state = "TIMED_OUT"
	case result.Status == "TIMEOUT":
		state = "TIMED_OUT"
	case result.Status == "ERROR":
		state = "FAILED"
	}

	e.transition(c, "FINALIZING", "")
	if e.Durable != nil {
		if err := e.Durable.Complete(c, result); err != nil {
			e.fail(err)
			return
		}
	} else if ctx.Err() != nil {
		// Bound best effort MQTT on shutdown; an optional synchronous upload
		// must not hold the process open. Its local capture remains on disk.
		terminal, release := context.WithTimeout(context.WithoutCancel(ctx), shutdownPublishTimeout)
		defer release()
		e.publish(terminal, "telemetry", result)
	} else {
		if e.Complete != nil {
			result = e.Complete(ctx, c, result)
		}
		e.publish(ctx, "telemetry", result)
	}
	e.transition(c, state, result.Error)
}

func setTerminalResult(r *vectors.Result, c commands.Command, status, code string, started time.Time) {
	r.ExecutionID, r.NodeID, r.TargetID = c.ExecutionID, c.NodeID, c.TargetID
	r.Status, r.Error, r.ObservedResult = status, code, ""
	if r.Timestamp == "" {
		r.Timestamp = time.Now().UTC().Format(time.RFC3339Nano)
		r.DurationMS = time.Since(started).Milliseconds()
	}
	if r.Metrics == nil {
		r.Metrics = map[string]any{}
	}
}

func (e *Executor) progressContext(ctx context.Context) context.Context {
	if e.Durable != nil {
		return context.WithoutCancel(ctx)
	}
	return ctx
}

func (e *Executor) abort(ctx context.Context, c commands.Command, state, code string) {
	if e.Durable != nil {
		if err := e.Durable.Abort(c, code); err != nil {
			e.fail(err)
			return
		}
	} else {
		e.event(ctx, c, "ERROR", code)
	}
	e.transition(c, state, code)
}

func (e *Executor) cancelQueued(ctx context.Context, c commands.Command) {
	terminal, cancel := context.WithTimeout(context.WithoutCancel(ctx), shutdownPublishTimeout)
	defer cancel()
	e.abort(terminal, c, "CANCELED", canceledCode)
}

func (e *Executor) shutdown(ctx context.Context) {
	e.admission.Lock()
	e.stopped = true
	e.admission.Unlock()
	terminal, cancel := context.WithTimeout(context.WithoutCancel(ctx), shutdownPublishTimeout)
	defer cancel()
	for {
		select {
		case c := <-e.queue:
			if !e.failed.Load() {
				e.abort(terminal, c, "CANCELED", canceledCode)
			}
			e.finish(c)
		default:
			return
		}
	}
}

func (e *Executor) transition(c commands.Command, state, code string) {
	e.Logger.Info("execution_state", "execution_id", c.ExecutionID, "state", state, "code", code)
}
