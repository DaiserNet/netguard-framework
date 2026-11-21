package presence

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"netguard/edge/internal/commands"
	"netguard/edge/internal/config"
	"netguard/edge/internal/version"
)

func responseNode(request Registration) Node {
	now := time.Now().UTC().Format(time.RFC3339Nano)
	return Node{NodeID: request.NodeID, FirmwareVersion: request.FirmwareVersion, IP: request.IPAddress, LogicalSegment: request.LogicalSegment, NodeType: request.NodeType, Architecture: request.Architecture, Capabilities: []string{}, Status: "ACTIVE", RegisteredAt: now, LastActivityAt: now}
}

func TestRegistrationAdvertisesOnlyImplementedCapabilities(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var p Registration
		if json.NewDecoder(r.Body).Decode(&p) != nil {
			t.Error("bad registration")
			return
		}
		if len(p.Capabilities) != 5 {
			t.Errorf("capabilities: %v", p.Capabilities)
		}
		n := responseNode(p)
		n.Capabilities = p.Capabilities
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(n)
	}))
	defer server.Close()
	r := newTestRegistrar()
	r.Capabilities = commands.Capabilities()
	defer r.Close()
	if _, err := r.Register(context.Background(), testConfig(server.URL), version.Current()); err != nil {
		t.Fatal(err)
	}
}
func testConfig(url string) config.PresenceConfig {
	return config.PresenceConfig{Enabled: true, NodeID: "NG-EDGE-DEV", IdentityFile: "unused-test", InterfaceName: "test", LogicalSegment: "laboratorio-b", RegisterURL: url + "/api/v1/nodes/register"}
}
func newTestRegistrar() *Registrar {
	return NewRegistrar(func(context.Context) (string, error) { return "192.168.50.254", nil }, slog.New(slog.NewTextHandler(io.Discard, nil)))
}

func TestRegistrationUpsertPayloadAndTLS(t *testing.T) {
	var mu sync.Mutex
	nodes := make(map[string]Node)
	count := 0
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "POST" || r.URL.Path != "/api/v1/nodes/register" || r.Header.Get("Authorization") != "" || r.Header.Get("Content-Type") != "application/json" {
			t.Error("wrong HTTP contract")
			http.Error(w, "bad", 400)
			return
		}
		var payload Registration
		if json.NewDecoder(r.Body).Decode(&payload) != nil {
			t.Error("invalid request")
			return
		}
		if payload.NodeID != "NG-EDGE-DEV" || payload.IPAddress != "192.168.50.254" || payload.NodeType != "ORANGE_PI" || payload.Architecture != version.Current().Arch || payload.Capabilities == nil || len(payload.Capabilities) != 0 {
			t.Error("incorrect identity/capabilities")
		}
		mu.Lock()
		defer mu.Unlock()
		count++
		node := responseNode(payload)
		if old, ok := nodes[payload.NodeID]; ok {
			node.RegisteredAt = old.RegisteredAt
		}
		nodes[payload.NodeID] = node
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		json.NewEncoder(w).Encode(node)
	}))
	defer server.Close()
	r := newTestRegistrar()
	r.Doer = server.Client()
	defer r.Close()
	first, err := r.Register(context.Background(), testConfig(server.URL), version.Current())
	if err != nil {
		t.Fatal(err)
	}
	second, err := r.Register(context.Background(), testConfig(server.URL), version.Current())
	if err != nil {
		t.Fatal(err)
	}
	if len(nodes) != 1 || count != 2 || first.RegisteredAt != second.RegisteredAt {
		t.Fatal("fixture upsert produced duplicate identity")
	}
}

func TestRegistrationBackoffAndIPResampling(t *testing.T) {
	count := 0
	ips := 0
	var delays []time.Duration
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		count++
		if count <= 6 {
			w.WriteHeader(503)
			return
		}
		var payload Registration
		json.NewDecoder(r.Body).Decode(&payload)
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(responseNode(payload))
	}))
	defer server.Close()
	r := newTestRegistrar()
	defer r.Close()
	r.IP = func(context.Context) (string, error) { ips++; return "192.168.50.254", nil }
	r.Jitter = func(d time.Duration) time.Duration { return d }
	r.Wait = func(_ context.Context, d time.Duration) error { delays = append(delays, d); return nil }
	if _, err := r.Register(context.Background(), testConfig(server.URL), version.Current()); err != nil {
		t.Fatal(err)
	}
	want := []time.Duration{2 * time.Second, 4 * time.Second, 8 * time.Second, 16 * time.Second, 30 * time.Second, 30 * time.Second}
	if count != 7 || ips != 7 || len(delays) != len(want) {
		t.Fatal("retry count/IP resampling wrong")
	}
	for i := range want {
		if delays[i] != want[i] {
			t.Fatal("backoff sequence wrong")
		}
	}
	for failure := 0; failure < 15; failure++ {
		for i := 0; i < 20; i++ {
			base := BaseBackoff(failure)
			d := defaultJitter(base)
			if d < base-base/5 || d > base+base/5 || d > 30*time.Second {
				t.Fatal("jitter out of bounds")
			}
		}
	}
}

func TestRegistrationPermanentFailuresNeverRetry(t *testing.T) {
	for _, tc := range []struct {
		name   string
		status int
		kind   string
		body   func(Registration) any
	}{
		{"400", 400, "application/json", nil}, {"401", 401, "application/json", nil}, {"403", 403, "application/json", nil}, {"404", 404, "application/json", nil}, {"redirect", 302, "application/json", nil},
		{"wrong content type", 200, "text/plain", func(p Registration) any { return responseNode(p) }},
		{"wrong node", 200, "application/json", func(p Registration) any { n := responseNode(p); n.NodeID = "OTHER-NODE"; return n }},
		{"false capabilities", 200, "application/json", func(p Registration) any { n := responseNode(p); n.Capabilities = []string{"TCP_CONNECT"}; return n }},
		{"malformed", 200, "application/json", func(Registration) any { return "private-remote-value" }},
		{"null", 200, "application/json", func(Registration) any { return nil }},
		{"oversized", 200, "application/json", func(Registration) any { return strings.Repeat("x", maxResponseBytes+1) }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			count := 0
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				count++
				var p Registration
				json.NewDecoder(r.Body).Decode(&p)
				w.Header().Set("Content-Type", tc.kind)
				w.Header().Set("Location", "http://127.0.0.1:1/not-authorized")
				w.WriteHeader(tc.status)
				if tc.body != nil {
					json.NewEncoder(w).Encode(tc.body(p))
				}
			}))
			defer server.Close()
			r := newTestRegistrar()
			defer r.Close()
			r.Wait = func(context.Context, time.Duration) error {
				t.Error("permanent failure retried")
				return errors.New("stop")
			}
			_, err := r.Register(context.Background(), testConfig(server.URL), version.Current())
			var expected *RegistrationError
			if !errors.As(err, &expected) || expected.Temporary || count != 1 {
				t.Fatalf("failure not permanent: %v, count=%d", err, count)
			}
			if strings.Contains(err.Error(), "private-remote-value") {
				t.Fatal("remote data leaked")
			}
		})
	}
}

func TestRegistrationCancellation(t *testing.T) {
	release := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		io.Copy(io.Discard, r.Body)
		select {
		case <-r.Context().Done():
		case <-release:
		}
	}))
	defer func() { close(release); server.Close() }()
	r := newTestRegistrar()
	defer r.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()
	if _, err := r.Register(ctx, testConfig(server.URL), version.Current()); !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("cancellation ignored: %v", err)
	}
	ctx, cancel2 := context.WithCancel(context.Background())
	cancel2()
	if err := Wait(ctx, time.Hour); err != context.Canceled {
		t.Fatal("backoff wait not cancellable")
	}
}

type closeBody struct {
	io.Reader
	closed bool
}

func (b *closeBody) Close() error { b.closed = true; return nil }

type doerFunc func(*http.Request) (*http.Response, error)

func (f doerFunc) Do(r *http.Request) (*http.Response, error) { return f(r) }
func TestRegistrationClosesResponseAndHandlesIPError(t *testing.T) {
	r := newTestRegistrar()
	defer r.Close()
	body := &closeBody{Reader: strings.NewReader("malformed")}
	r.Doer = doerFunc(func(*http.Request) (*http.Response, error) {
		return &http.Response{StatusCode: 200, Header: http.Header{"Content-Type": []string{"application/json"}}, Body: body}, nil
	})
	if _, err := r.Register(context.Background(), testConfig("http://127.0.0.1"), version.Current()); err == nil || !body.closed {
		t.Fatal("invalid response accepted or body not closed")
	}
	r.IP = func(context.Context) (string, error) { return "", errors.New("PRESENCE_INTERFACE_NOT_FOUND") }
	r.Wait = func(context.Context, time.Duration) error { t.Error("invalid interface retried"); return nil }
	if _, err := r.Register(context.Background(), testConfig("http://127.0.0.1"), version.Current()); err == nil || err.Error() != "PRESENCE_INTERFACE_NOT_FOUND" {
		t.Fatal("wrong interface not rejected")
	}
}
