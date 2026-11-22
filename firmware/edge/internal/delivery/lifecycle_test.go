package delivery

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"netguard/edge/internal/capture"
	"netguard/edge/internal/commands"
	"netguard/edge/internal/executor"
	"netguard/edge/internal/vectors"
)

func TestShutdownClosesSocketAndPersistsQueue(t *testing.T) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	port := listener.Addr().(*net.TCPAddr).Port
	clientHello := make(chan struct{})
	peerDone := make(chan error, 1)
	go func() {
		conn, err := listener.Accept()
		if err != nil {
			peerDone <- err
			return
		}
		defer conn.Close()
		conn.SetReadDeadline(time.Now().Add(8 * time.Second))
		if _, err = io.ReadFull(conn, make([]byte, 5)); err != nil {
			peerDone <- err
			return
		}
		close(clientHello)
		// Read the rest of the ClientHello but never answer. The peer must
		// close the connection when its handshake context is canceled.
		_, err = io.Copy(io.Discard, conn)
		peerDone <- err
	}()

	o := options(t)
	helper := os.Getenv("NG_EDGE_CAPTURE_HELPER")
	o.Evidence = helper != ""
	o.CaptureDirectory = filepath.Join(t.TempDir(), "capture")
	s := openStore(t, o)
	policy := commands.Policy{Targets: []commands.Target{{ID: "target", IP: "127.0.0.1", Ports: []int{port}, Vectors: []string{"TLS_CHECK"}, TLSHostnames: []string{"localhost"}}}}
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	v, err := vectors.New("")
	if err != nil {
		t.Fatal(err)
	}
	run := v.Execute
	if helper != "" {
		manager, err := capture.New(o.CaptureDirectory, helper, "lo")
		if err != nil {
			t.Fatal(err)
		}
		run = (&capture.Runner{Manager: manager, Policy: policy, NodeID: o.NodeID, Vector: run, Logger: logger}).Execute
	}
	var calls atomic.Int32
	e := executor.New(o.NodeID, policy, 1, s, func(ctx context.Context, c commands.Command) vectors.Result {
		calls.Add(1)
		return run(ctx, c)
	}, logger)
	e.Durable = s
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan struct{})
	go func() { defer close(done); e.Run(ctx) }()
	submit := func(n int) error {
		c := command(n)
		c.Port, c.Vector, c.Protocol = &port, "TLS_CHECK", "TLS"
		c.Parameters.TLSHostname = "localhost"
		c.Parameters.TimeoutMS = 15000
		payload, _ := json.Marshal(c)
		return e.Submit(ctx, payload)
	}
	if err = submit(1); err != nil {
		t.Fatal(err)
	}
	select {
	case <-clientHello:
	case err = <-peerDone:
		t.Fatal(err)
	case <-time.After(6 * time.Second):
		t.Fatal("TLS measurement did not start")
	}
	if err = submit(2); err != nil {
		t.Fatal(err)
	}
	if err = submit(3); err == nil || err.Error() != "COMMAND_QUEUE_FULL" {
		t.Fatal("missing queue-full rejection", err)
	}
	secondRun := make(chan struct{})
	go func() { e.Run(ctx); close(secondRun) }()
	select {
	case <-secondRun:
	case <-time.After(time.Second):
		t.Fatal("second worker attempted to run")
	}
	// A receive-buffer rejection for a copy of the active command must not
	// add a terminal error ahead of the original execution.
	duplicate, _ := json.Marshal(command(1))
	e.Reject(ctx, duplicate, "COMMAND_RECEIVE_BUFFER_FULL")
	cancel()
	select {
	case <-done:
	case <-time.After(4 * time.Second):
		t.Fatal("executor did not shut down")
	}
	select {
	case err = <-peerDone:
		if err != nil {
			t.Fatal("TLS socket was not closed", err)
		}
	case <-time.After(time.Second):
		t.Fatal("TLS socket still open after shutdown")
	}
	if calls.Load() != 1 {
		t.Fatal("queued or rejected job opened a socket")
	}
	if err = e.Submit(context.Background(), duplicate); err == nil || err.Error() != "EXECUTOR_STOPPED" {
		t.Fatal("accepted submission after shutdown", err)
	}
	if err = s.Close(); err != nil {
		t.Fatal(err)
	}
	s = openStore(t, o)
	active, queued, rejected := s.items[command(1).ExecutionID], s.items[command(2).ExecutionID], s.items[command(3).ExecutionID]
	if active == nil || !active.Finished || active.Final == nil || len(active.Events) != 2 {
		t.Fatal("active outcome was not committed exactly once")
	}
	var final vectors.Result
	if err = json.Unmarshal(active.Final.Payload, &final); err != nil || final.Status != "ERROR" || final.Error != "EXECUTION_CANCELED" || final.ObservedResult != "" {
		t.Fatal("incorrect terminal observation", final, err)
	}
	if _, ok := final.Metrics["tlsDetails"]; !ok {
		t.Fatal("TLS diagnostics lost on cancellation")
	}
	if helper != "" && (active.Evidence == nil || len(active.Evidence.Data) <= 24) {
		t.Fatal("partial PCAP not committed after cancellation")
	}
	if queued == nil || !queued.Finished || queued.Started || len(queued.Events) != 2 || !strings.Contains(string(queued.Events[1].Payload), "EXECUTION_CANCELED") {
		t.Fatal("queued job lacks a committed cancellation")
	}
	if rejected == nil || !rejected.Finished || rejected.Started || len(rejected.Events) != 1 || !strings.Contains(string(rejected.Events[0].Payload), "COMMAND_QUEUE_FULL") {
		t.Fatal("queue-full terminal event missing")
	}
	t.Logf("one TLS socket closed, queued job canceled, excess job rejected, records recovered; real PCAP=%t", helper != "")
}
