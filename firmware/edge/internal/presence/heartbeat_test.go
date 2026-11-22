package presence

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"netguard/edge/internal/version"
)

type fakePublisher struct {
	calls     int
	topic     string
	payloads  [][]byte
	failFirst bool
}

func (f *fakePublisher) AwaitReady(ctx context.Context) error { return ctx.Err() }
func (f *fakePublisher) Publish(_ context.Context, topic string, payload []byte) error {
	f.calls++
	f.topic = topic
	f.payloads = append(f.payloads, append([]byte(nil), payload...))
	if f.failFirst && f.calls == 1 {
		return errors.New("MQTT_NETWORK_ERROR")
	}
	return nil
}

func TestHeartbeatAfterRegistrationAndTransientPublishRecovery(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var p Registration
		json.NewDecoder(r.Body).Decode(&p)
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(responseNode(p))
	}))
	defer server.Close()
	r := newTestRegistrar()
	defer r.Close()
	publisher := &fakePublisher{failFirst: true}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	waits := 0
	runner := Runner{Registrar: r, Publisher: publisher, Logger: r.Logger, Config: testConfig(server.URL), Info: version.Current(), Topic: "netguard/nodes/NG-EDGE-DEV/heartbeat", StartedAt: time.Now().Add(-time.Second), Wait: func(_ context.Context, d time.Duration) error {
		if d != 4*time.Second {
			t.Error("wrong heartbeat interval")
		}
		waits++
		if waits == 3 {
			cancel()
			return ctx.Err()
		}
		return nil
	}}
	if err := runner.Run(ctx); err != context.Canceled {
		t.Fatal(err)
	}
	if publisher.calls != 3 || len(publisher.payloads) != 3 {
		t.Fatal("heartbeat recovery failed")
	}
	for _, payload := range publisher.payloads {
		var raw map[string]json.RawMessage
		if json.Unmarshal(payload, &raw) != nil || len(raw) != 4 {
			t.Fatal("heartbeat contains invented fields")
		}
		var hb Heartbeat
		if json.Unmarshal(payload, &hb) != nil || hb.NodeID != "NG-EDGE-DEV" || hb.Status != "ACTIVE" || hb.FirmwareVersion != version.Version || hb.UptimeMS < 1000 {
			t.Fatal("heartbeat payload incorrect")
		}
	}
}

func TestNoHeartbeatAfterHTTP400(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(400) }))
	defer server.Close()
	r := newTestRegistrar()
	defer r.Close()
	publisher := &fakePublisher{}
	runner := Runner{Registrar: r, Publisher: publisher, Logger: r.Logger, Config: testConfig(server.URL), Info: version.Current()}
	if err := runner.Run(context.Background()); err == nil || publisher.calls != 0 {
		t.Fatal("heartbeat sent without confirmed registration")
	}
}

func TestHeartbeatReflectsExecutorBusyState(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, request *http.Request) {
		var p Registration
		json.NewDecoder(request.Body).Decode(&p)
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(responseNode(p))
	}))
	defer server.Close()
	registrar := newTestRegistrar()
	defer registrar.Close()
	publisher := &fakePublisher{}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	busy := true
	runner := Runner{Registrar: registrar, Publisher: publisher, Logger: registrar.Logger, Config: testConfig(server.URL), Info: version.Current(), Busy: func() bool { return busy }, Wait: func(context.Context, time.Duration) error {
		if !busy {
			cancel()
			return ctx.Err()
		}
		busy = false
		return nil
	}}
	if e := runner.Run(ctx); e != context.Canceled {
		t.Fatal(e)
	}
	for i, status := range []string{"EXECUTING", "ACTIVE"} {
		var hb Heartbeat
		if e := json.Unmarshal(publisher.payloads[i], &hb); e != nil || hb.Status != status {
			t.Fatal(hb, e)
		}
	}
}
