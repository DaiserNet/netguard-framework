package presence

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"netguard/edge/internal/version"
)

func TestReregisterAfterIPChange(t *testing.T) {
	var mu sync.Mutex
	requests := []Registration{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var p Registration
		if err := json.NewDecoder(r.Body).Decode(&p); err != nil {
			t.Error(err)
			w.WriteHeader(400)
			return
		}
		mu.Lock()
		requests = append(requests, p)
		mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(responseNode(p))
	}))
	defer server.Close()
	registrar := newTestRegistrar()
	defer registrar.Close()
	ip := "10.50.20.10"
	ipReads := 0
	registrar.IP = func(context.Context) (string, error) { ipReads++; return ip, nil }
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	waits := 0
	runner := Runner{Registrar: registrar, Publisher: &fakePublisher{}, Logger: registrar.Logger, Config: testConfig(server.URL), Info: version.Current(), Topic: "netguard/nodes/NG-EDGE-DEV/heartbeat", Wait: func(_ context.Context, _ time.Duration) error {
		waits++
		ip = "10.50.20.11"
		if waits >= 8 {
			cancel()
			return ctx.Err()
		}
		return nil
	}}
	if err := runner.Run(ctx); err != context.Canceled {
		t.Fatal(err)
	}
	mu.Lock()
	defer mu.Unlock()
	if len(requests) < 2 || requests[len(requests)-1].IPAddress != "10.50.20.11" {
		t.Fatalf("IP changed during heartbeats, but registry was not refreshed: registrations=%d, IP reads=%d, last IP=%s", len(requests), ipReads, requests[len(requests)-1].IPAddress)
	}
}

func TestIPChangeRegistrationRetriesTransientFailure(t *testing.T) {
	requests := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests++
		if requests == 2 {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		var p Registration
		if json.NewDecoder(r.Body).Decode(&p) != nil {
			t.Error("bad payload")
			return
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(responseNode(p))
	}))
	defer server.Close()
	r := newTestRegistrar()
	defer r.Close()
	ip := "10.50.20.10"
	r.IP = func(context.Context) (string, error) { return ip, nil }
	retries := 0
	r.Wait = func(context.Context, time.Duration) error { retries++; return nil }
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	publisher := &fakePublisher{}
	waits := 0
	runner := Runner{Registrar: r, Publisher: publisher, Logger: r.Logger, Config: testConfig(server.URL), Info: version.Current(), Topic: "netguard/nodes/NG-EDGE-DEV/heartbeat", Wait: func(context.Context, time.Duration) error {
		waits++
		ip = "10.50.20.11"
		if waits == 3 {
			cancel()
			return ctx.Err()
		}
		return nil
	}}
	if err := runner.Run(ctx); err != context.Canceled {
		t.Fatal(err)
	}
	if requests != 3 || retries != 1 || publisher.calls != 3 {
		t.Fatalf("requests=%d retries=%d heartbeats=%d", requests, retries, publisher.calls)
	}
}
