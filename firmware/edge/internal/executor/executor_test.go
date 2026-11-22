package executor

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"netguard/edge/internal/commands"
	"netguard/edge/internal/vectors"
)

type publication struct {
	topic string
	data  map[string]any
}
type recorder struct {
	mu     sync.Mutex
	items  []publication
	signal chan struct{}
}

func (r *recorder) Publish(_ context.Context, topic string, b []byte) error {
	var data map[string]any
	if err := json.Unmarshal(b, &data); err != nil {
		return err
	}
	r.mu.Lock()
	r.items = append(r.items, publication{topic, data})
	r.mu.Unlock()
	select {
	case r.signal <- struct{}{}:
	default:
	}
	return nil
}
func command(n int) []byte {
	port := 8080
	now := time.Now().UTC()
	c := commands.Command{Command: "RUN_AUDIT", ExecutionID: fmt.Sprintf("%08d-1111-4111-8111-111111111111", n), TestCaseID: "22222222-2222-4222-8222-222222222222", AuditID: "audit", NodeID: "edge-test", Vector: "TCP_CONNECT", TargetID: "debian", TargetIP: "127.0.0.1", Protocol: "TCP", Port: &port, Timestamp: now.Format(time.RFC3339Nano), Parameters: commands.Parameters{TimeoutMS: 500, CommandID: fmt.Sprintf("%08d-3333-4333-8333-333333333333", n), ContractVersion: commands.ContractVersion, ExpiresAt: now.Add(time.Minute).Format(time.RFC3339Nano)}}
	b, _ := json.Marshal(c)
	return b
}
func engine(capacity int, run ExecuteFunc) (*Executor, *recorder) {
	r := &recorder{signal: make(chan struct{}, 16)}
	policy := commands.Policy{Targets: []commands.Target{{ID: "debian", IP: "127.0.0.1", Ports: []int{8080}, Vectors: commands.Capabilities()}}}
	e := New("edge-test", policy, capacity, r, run, slog.New(slog.NewTextHandler(io.Discard, nil)))
	return e, r
}

func TestQueueFullAndRejectionsNeverExecute(t *testing.T) {
	var calls atomic.Int32
	e, r := engine(1, func(context.Context, commands.Command) vectors.Result { calls.Add(1); return vectors.Result{} })
	if err := e.Submit(context.Background(), command(1)); err != nil {
		t.Fatal(err)
	}
	if err := e.Submit(context.Background(), command(2)); err == nil || err.Error() != "COMMAND_QUEUE_FULL" {
		t.Fatal(err)
	}
	bad := command(3)
	var c commands.Command
	json.Unmarshal(bad, &c)
	c.TargetIP = "8.8.8.8"
	bad, _ = json.Marshal(c)
	if err := e.Submit(context.Background(), bad); err == nil {
		t.Fatal("accepted unauthorized target")
	}
	if calls.Load() != 0 {
		t.Fatal("rejection generated traffic")
	}
	<-e.queue // free space without executing the accepted first command
	if err := e.Submit(context.Background(), command(2)); err != nil || len(e.queue) != 0 {
		t.Fatal("redelivery of a queue rejection was admitted later", err)
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if len(r.items) != 3 || r.items[1].data["errorCode"] != "COMMAND_QUEUE_FULL" || r.items[2].data["errorCode"] != "TARGET_NOT_AUTHORIZED" {
		t.Fatal(r.items)
	}
}

func TestSingleExecutionDedupAndOrderedEvents(t *testing.T) {
	started := make(chan struct{}, 2)
	release := make(chan struct{})
	var calls, active, maximum atomic.Int32
	e, r := engine(2, func(ctx context.Context, c commands.Command) vectors.Result {
		calls.Add(1)
		n := active.Add(1)
		for {
			m := maximum.Load()
			if n <= m || maximum.CompareAndSwap(m, n) {
				break
			}
		}
		started <- struct{}{}
		select {
		case <-release:
		case <-ctx.Done():
		}
		active.Add(-1)
		return vectors.Result{ExecutionID: c.ExecutionID, NodeID: c.NodeID, TargetID: c.TargetID, Status: "SUCCESS"}
	})
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan struct{})
	go func() { defer close(done); e.Run(ctx) }()
	if err := e.Submit(ctx, command(1)); err != nil {
		t.Fatal(err)
	}
	select {
	case <-started:
	case <-time.After(3 * time.Second):
		t.Fatal("worker not started")
	}
	if err := e.Submit(ctx, command(1)); err != nil {
		t.Fatal(err)
	}
	if err := e.Submit(ctx, command(2)); err != nil {
		t.Fatal(err)
	}
	if calls.Load() != 1 {
		t.Fatal("duplicate/concurrent execution")
	}
	close(release)
	deadline := time.After(3 * time.Second)
	for {
		r.mu.Lock()
		n := len(r.items)
		r.mu.Unlock()
		if n >= 6 {
			break
		}
		select {
		case <-r.signal:
		case <-deadline:
			t.Fatal("missing lifecycle events")
		}
	}
	cancel()
	<-done
	if calls.Load() != 2 || maximum.Load() != 1 {
		t.Fatal("execution count/concurrency")
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	states := []string{}
	for _, p := range r.items {
		if p.data["executionId"] == "00000001-1111-4111-8111-111111111111" {
			if p.topic == "netguard/nodes/edge-test/telemetry" {
				states = append(states, "telemetry")
			} else {
				states = append(states, fmt.Sprint(p.data["status"]))
			}
		}
	}
	if fmt.Sprint(states) != "[RECEIVED RUNNING telemetry]" {
		t.Fatal(states)
	}
}

func TestExpiredQueuedAndCancellation(t *testing.T) {
	e, _ := engine(2, func(context.Context, commands.Command) vectors.Result {
		t.Error("expired command executed")
		return vectors.Result{}
	})
	var c commands.Command
	json.Unmarshal(command(1), &c)
	c.Parameters.ExpiresAt = time.Now().Add(40 * time.Millisecond).Format(time.RFC3339Nano)
	b, _ := json.Marshal(c)
	if err := e.Submit(context.Background(), b); err != nil {
		t.Fatal(err)
	}
	time.Sleep(60 * time.Millisecond)
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { e.Run(ctx); close(done) }()
	time.Sleep(20 * time.Millisecond)
	cancel()
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("shutdown hung")
	}
	started := make(chan struct{})
	e, _ = engine(1, func(ctx context.Context, c commands.Command) vectors.Result {
		close(started)
		<-ctx.Done()
		return vectors.Result{}
	})
	ctx, cancel = context.WithCancel(context.Background())
	done = make(chan struct{})
	go func() { e.Run(ctx); close(done) }()
	e.Submit(ctx, command(2))
	<-started
	cancel()
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("active execution not canceled")
	}
}

func TestDeliveryUsesLiveContextAfterMeasurementDeadline(t *testing.T) {
	var measurement context.Context
	e, r := engine(1, func(ctx context.Context, c commands.Command) vectors.Result {
		op, cancel := context.WithTimeout(ctx, 5*time.Millisecond)
		defer cancel()
		measurement = op
		<-op.Done()
		return vectors.Result{ExecutionID: c.ExecutionID, NodeID: c.NodeID, TargetID: c.TargetID, Status: "SUCCESS", Metrics: map[string]any{}}
	})
	completed := make(chan struct{})
	e.Complete = func(ctx context.Context, c commands.Command, result vectors.Result) vectors.Result {
		if measurement.Err() == nil {
			t.Error("measurement was not canceled before delivery")
		}
		if ctx.Err() != nil {
			t.Error("delivery inherited a canceled measurement context")
		}
		close(completed)
		return result
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan struct{})
	go func() { defer close(done); e.Run(ctx) }()
	if err := e.Submit(ctx, command(42)); err != nil {
		t.Fatal(err)
	}
	select {
	case <-completed:
	case <-time.After(3 * time.Second):
		t.Fatal("delivery not called")
	}
	for {
		r.mu.Lock()
		n := len(r.items)
		r.mu.Unlock()
		if n == 3 {
			break
		}
		select {
		case <-r.signal:
		case <-time.After(3 * time.Second):
			t.Fatal("telemetry not published after delivery")
		}
	}
	cancel()
	<-done
}

func TestBusyIncludesQueueExecutionAndCompletion(t *testing.T) {
	started := make(chan struct{})
	release := make(chan struct{})
	completing := make(chan struct{})
	delivered := make(chan struct{})
	e, _ := engine(1, func(ctx context.Context, c commands.Command) vectors.Result {
		close(started)
		<-release
		return vectors.Result{ExecutionID: c.ExecutionID, NodeID: c.NodeID, Status: "SUCCESS", Metrics: map[string]any{}}
	})
	e.Complete = func(ctx context.Context, c commands.Command, r vectors.Result) vectors.Result {
		close(completing)
		<-delivered
		return r
	}
	if e.Busy() {
		t.Fatal("new worker busy")
	}
	if err := e.Submit(context.Background(), command(51)); err != nil {
		t.Fatal(err)
	}
	if !e.Busy() {
		t.Fatal("queued audit reported idle")
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan struct{})
	go func() { defer close(done); e.Run(ctx) }()
	<-started
	if !e.Busy() {
		t.Fatal("running audit idle")
	}
	close(release)
	<-completing
	if !e.Busy() {
		t.Fatal("delivery reported idle")
	}
	close(delivered)
	deadline := time.After(3 * time.Second)
	for e.Busy() {
		select {
		case <-deadline:
			t.Fatal("finished audit busy")
		case <-time.After(time.Millisecond):
		}
	}
	cancel()
	<-done
}

func TestExecutorEnforcesMeasurementDeadline(t *testing.T) {
	e, r := engine(1, func(ctx context.Context, c commands.Command) vectors.Result {
		<-ctx.Done()
		return vectors.Result{Status: "SUCCESS", ObservedResult: "ALLOWED", Metrics: map[string]any{"diagnostic": "partial"}}
	})
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan struct{})
	go func() { defer close(done); e.Run(ctx) }()
	if err := e.Submit(ctx, command(60)); err != nil {
		t.Fatal(err)
	}
	timer := time.NewTimer(4 * time.Second)
	defer timer.Stop()
	for {
		r.mu.Lock()
		if len(r.items) == 3 {
			final := r.items[2]
			r.mu.Unlock()
			if final.topic != "netguard/nodes/edge-test/telemetry" || final.data["status"] != "TIMEOUT" || final.data["error"] != "EXECUTION_DEADLINE_EXCEEDED" || final.data["observedResult"] != nil || final.data["metrics"].(map[string]any)["diagnostic"] != "partial" {
				t.Fatal(final)
			}
			break
		}
		r.mu.Unlock()
		select {
		case <-r.signal:
		case <-timer.C:
			t.Fatal("measurement exceeded its timeout budget")
		}
	}
	cancel()
	<-done
}
