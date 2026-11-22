package presence

import (
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"sync"
	"testing"
	"time"
)

// Manual test receiver only. It is absent from the agent executable and has no
// database, login, audit, command or telemetry APIs. No production fallback.
func TestRegistrationFixture(t *testing.T) {
	listen := os.Getenv("NG_EDGE_REGISTER_FIXTURE_LISTEN")
	if listen == "" {
		t.Skip("manual registration fixture is not enabled")
	}
	host, _, err := net.SplitHostPort(listen)
	if err != nil || (host != "127.0.0.1" && host != "192.168.50.10") {
		t.Fatal("fixture bind must be explicit loopback or confirmed lab IP")
	}
	mode := os.Getenv("NG_EDGE_REGISTER_FIXTURE_MODE")
	if mode == "" {
		mode = "ok"
	}
	if mode != "ok" && mode != "400" && mode != "503" {
		t.Fatal("invalid fixture mode")
	}
	duration := 2 * time.Minute
	if text := os.Getenv("NG_EDGE_REGISTER_FIXTURE_DURATION"); text != "" {
		duration, err = time.ParseDuration(text)
		if err != nil || duration < time.Second || duration > 10*time.Minute {
			t.Fatal("fixture duration must be 1s..10m")
		}
	}
	listener, err := net.Listen("tcp", listen)
	if err != nil {
		t.Fatal(err)
	}
	var mu sync.Mutex
	nodes := make(map[string]Node)
	requests := 0
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "POST" || r.URL.Path != "/api/v1/nodes/register" {
			w.WriteHeader(404)
			return
		}
		mu.Lock()
		defer mu.Unlock()
		requests++
		status := 200
		if mode == "400" {
			status = 400
		}
		if mode == "503" {
			status = 503
		}
		var payload Registration
		decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192))
		decoder.DisallowUnknownFields()
		if decoder.Decode(&payload) != nil || !nodeIDPattern.MatchString(payload.NodeID) || payload.NodeType != "ORANGE_PI" || payload.Architecture == "" || payload.FirmwareVersion == "" || payload.LogicalSegment == "" || payload.Capabilities == nil || len(payload.Capabilities) != 0 {
			status = 400
		}
		if _, exists := nodes[payload.NodeID]; !exists && len(nodes) >= 8 {
			status = 503
		}
		w.Header().Set("Content-Type", "application/json")
		if status != 200 {
			w.WriteHeader(status)
			json.NewEncoder(w).Encode(map[string]string{"fixture": "registration-only"})
		} else {
			node := responseNode(payload)
			if old, exists := nodes[payload.NodeID]; exists {
				node.RegisteredAt = old.RegisteredAt
			}
			nodes[payload.NodeID] = node
			json.NewEncoder(w).Encode(node)
		}
		fmt.Printf("FIXTURE_REGISTER status=%d requests=%d nodes=%d nodeId=%s\n", status, requests, len(nodes), payload.NodeID)
	})
	server := &httptest.Server{Listener: listener, Config: &http.Server{Handler: handler, ReadHeaderTimeout: 3 * time.Second, ReadTimeout: 5 * time.Second, WriteTimeout: 5 * time.Second, IdleTimeout: 5 * time.Second}}
	server.Start()
	defer server.Close()
	fmt.Printf("REGISTER_FIXTURE_READY url=%s mode=%s duration=%s TEST_ONLY_NO_DATABASE\n", server.URL, mode, duration)
	timer := time.NewTimer(duration)
	defer timer.Stop()
	<-timer.C
	mu.Lock()
	defer mu.Unlock()
	t.Logf("fixture stopped: requests=%d nodes=%d (not production Backend)", requests, len(nodes))
}
