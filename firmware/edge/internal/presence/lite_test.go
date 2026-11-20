package presence

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"netguard/edge/internal/config"
	"netguard/edge/internal/mqtt"
	"netguard/edge/internal/version"
)

type observedPublisher struct {
	client    *mqtt.Client
	confirmed chan Heartbeat
}

func (p *observedPublisher) AwaitReady(ctx context.Context) error { return p.client.AwaitReady(ctx) }
func (p *observedPublisher) Publish(ctx context.Context, topic string, payload []byte) error {
	if err := p.client.Publish(ctx, topic, payload); err != nil {
		return err
	}
	var heartbeat Heartbeat
	if err := json.Unmarshal(payload, &heartbeat); err != nil {
		return err
	}
	select {
	case p.confirmed <- heartbeat:
	case <-ctx.Done():
		return ctx.Err()
	}
	return nil
}

// Opt-in integration: real interface + EMQX, with an explicitly local HTTP
// contract fixture. It never registers with production Backend or touches DB.
func TestPresenceEMQXLite(t *testing.T) {
	path := os.Getenv("NG_EDGE_PRESENCE_LITE_CONFIG")
	if path == "" {
		t.Skip("set NG_EDGE_PRESENCE_LITE_CONFIG to opt in to Lite presence")
	}
	cfg, err := config.Load(path)
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Presence == nil || !cfg.Presence.Enabled || cfg.MQTT == nil || !cfg.MQTT.Enabled || cfg.MQTT.Profile != "lite" {
		t.Fatal("enabled presence and lite MQTT configuration required")
	}
	p := *cfg.Presence
	p.IdentityFile = filepath.Join(t.TempDir(), "node-id")
	if _, created, err := EnsureIdentity(p.IdentityFile, p.NodeID); err != nil || !created {
		t.Fatalf("identity: %v", err)
	}
	if _, created, err := EnsureIdentity(p.IdentityFile, p.NodeID); err != nil || created {
		t.Fatal("identity not stable across initialization")
	}
	var mu sync.Mutex
	requests := 0
	nodes := make(map[string]Node)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		requests++
		if requests == 1 {
			w.WriteHeader(503)
			return
		}
		var request Registration
		if r.URL.Path != "/api/v1/nodes/register" || json.NewDecoder(r.Body).Decode(&request) != nil {
			w.WriteHeader(400)
			return
		}
		node := responseNode(request)
		if old, ok := nodes[request.NodeID]; ok {
			node.RegisteredAt = old.RegisteredAt
		}
		nodes[request.NodeID] = node
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(node)
	}))
	defer server.Close()
	p.RegisterURL = server.URL + "/api/v1/nodes/register"
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	registrar := NewRegistrar(func(ctx context.Context) (string, error) { return InterfaceIPv4(ctx, p.InterfaceName) }, logger)
	defer registrar.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
	defer cancel()
	mq := *cfg.MQTT
	mq.ClientID = "ng-edge-presence-test"
	client, err := mqtt.New(ctx, mq, logger)
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		stop, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if err := client.Close(stop); err != nil {
			t.Error(err)
		}
	}()
	publisher := &observedPublisher{client: client, confirmed: make(chan Heartbeat, 4)}
	runner := Runner{Registrar: registrar, Publisher: publisher, Logger: logger, Config: p, Info: version.Current(), Topic: mqtt.NodeTopics(mq).Heartbeat, StartedAt: time.Now()}
	done := make(chan error, 1)
	go func() { done <- runner.Run(ctx) }()
	var heartbeats []Heartbeat
	for len(heartbeats) < 3 {
		select {
		case hb := <-publisher.confirmed:
			heartbeats = append(heartbeats, hb)
		case err := <-done:
			t.Fatalf("presence stopped: %v", err)
		case <-ctx.Done():
			t.Fatal("presence integration timed out")
		}
	}
	cancel()
	select {
	case err := <-done:
		if !errors.Is(err, context.Canceled) {
			t.Fatal(err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("presence did not cancel")
	}
	if heartbeats[1].UptimeMS-heartbeats[0].UptimeMS < 3900 || heartbeats[2].UptimeMS-heartbeats[1].UptimeMS < 3900 {
		t.Fatal("heartbeat cadence incorrect")
	}
	retryCtx, stop := context.WithTimeout(context.Background(), 5*time.Second)
	defer stop()
	if _, err := registrar.Register(retryCtx, p, version.Current()); err != nil {
		t.Fatal(err)
	}
	mu.Lock()
	defer mu.Unlock()
	if requests != 3 || len(nodes) != 1 {
		t.Fatal("fixture upsert/retry mismatch")
	}
	if nodes[p.NodeID].IP == "" || len(nodes[p.NodeID].Capabilities) != 0 {
		t.Fatal("node metadata invalid")
	}
	t.Logf("HTTP fixture: 503 retry + upsert, requests=%d nodes=%d ip=%s; three real QoS1 heartbeats at four-second cadence; identity reused", requests, len(nodes), nodes[p.NodeID].IP)
}
