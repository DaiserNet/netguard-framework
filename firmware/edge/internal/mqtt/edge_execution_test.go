package mqtt

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net"
	"sync/atomic"
	"testing"
	"time"

	"github.com/eclipse/paho.golang/packets"
	"netguard/edge/internal/commands"
	"netguard/edge/internal/executor"
	"netguard/edge/internal/vectors"
)

// Reproducible wire integration: actual Paho MQTT5/mTLS -> bounded command
// admission -> real TCP service -> result and telemetry packets with PUBACK.
// The broker fixture is not EMQX, and does not stand in for OPNsense evidence.
func TestEdgeCommandToTelemetryMQTT5MutualTLS(t *testing.T) {
	f, cfg := newFixture(t, fixtureOptions{suback: 1, mutual: true})
	client, _ := startClient(t, cfg)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	ready, stopReady := context.WithTimeout(ctx, 15*time.Second)
	defer stopReady()
	if err := client.AwaitReady(ready); err != nil {
		t.Fatal(err)
	}
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	var connections atomic.Int32
	serverDone := make(chan struct{})
	go func() {
		defer close(serverDone)
		for {
			conn, err := listener.Accept()
			if err != nil {
				return
			}
			connections.Add(1)
			conn.Close()
		}
	}()
	defer func() { listener.Close(); <-serverDone }()
	port := listener.Addr().(*net.TCPAddr).Port
	policy := commands.Policy{Targets: []commands.Target{{ID: "debian", IP: "127.0.0.1", Ports: []int{port}, Vectors: commands.Capabilities()}}}
	runner, _ := vectors.New("")
	worker := executor.New(cfg.NodeID, policy, 2, client, runner.Execute, slog.New(slog.NewTextHandler(io.Discard, nil)))
	workerDone := make(chan struct{})
	go func() { defer close(workerDone); worker.Run(ctx) }()
	routeDone := make(chan struct{})
	go func() {
		defer close(routeDone)
		for {
			select {
			case <-ctx.Done():
				return
			case m := <-client.Messages():
				_ = worker.Submit(ctx, m.Payload)
			}
		}
	}()
	defer func() { cancel(); <-workerDone; <-routeDone }()
	now := time.Now().UTC()
	c := commands.Command{Command: "RUN_AUDIT", ExecutionID: "11111111-1111-4111-8111-111111111111", TestCaseID: "22222222-2222-4222-8222-222222222222", AuditID: "audit-wire", NodeID: cfg.NodeID, Vector: "TCP_CONNECT", TargetID: "debian", TargetIP: "127.0.0.1", Protocol: "TCP", Port: &port, Timestamp: now.Format(time.RFC3339Nano), Parameters: commands.Parameters{TimeoutMS: 500, CommandID: "33333333-3333-4333-8333-333333333333", ContractVersion: commands.ContractVersion, ExpiresAt: now.Add(time.Minute).Format(time.RFC3339Nano)}}
	b, _ := json.Marshal(c)
	if err = f.send(NodeTopics(cfg).Command, b); err != nil {
		t.Fatal(err)
	}
	for _, suffix := range []string{"result", "result", "telemetry"} {
		p := f.next(t, packets.PUBLISH).publish
		if p.Topic != "netguard/nodes/"+cfg.NodeID+"/"+suffix || p.QoS != 1 || p.Retain {
			t.Fatalf("wrong publication: %+v", p)
		}
		var data map[string]any
		if json.Unmarshal(p.Payload, &data) != nil || data["executionId"] != c.ExecutionID || data["nodeId"] != cfg.NodeID {
			t.Fatal("lost correlation")
		}
		if suffix == "telemetry" && (data["status"] != "SUCCESS" || data["observedResult"] != "ALLOWED") {
			t.Fatal(data)
		}
	}
	// Duplicate delivery produces no second TCP connection. An unauthorized
	// command produces a correlated technical error before reaching the target.
	if err = f.send(NodeTopics(cfg).Command, b); err != nil {
		t.Fatal(err)
	}
	c.ExecutionID = "44444444-4444-4444-8444-444444444444"
	c.Parameters.CommandID = "55555555-5555-4555-8555-555555555555"
	c.TargetIP = "8.8.8.8"
	b, _ = json.Marshal(c)
	if err = f.send(NodeTopics(cfg).Command, b); err != nil {
		t.Fatal(err)
	}
	p := f.next(t, packets.PUBLISH).publish
	var rejected map[string]any
	json.Unmarshal(p.Payload, &rejected)
	if p.Topic != "netguard/nodes/"+cfg.NodeID+"/error" || rejected["errorCode"] != "TARGET_NOT_AUTHORIZED" || connections.Load() != 1 {
		t.Fatalf("rejection or dedup failed: %s %+v count=%d", p.Topic, rejected, connections.Load())
	}
}
