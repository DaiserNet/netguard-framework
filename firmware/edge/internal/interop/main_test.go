// Package interop holds opt-in tests of main-generated commands through the
// real Go admission/executor/vectors. Its file bridge replaces only the broker.
package interop

import (
	"context"
	"encoding/json"
	"encoding/pem"
	"fmt"
	"io"
	"log"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"golang.org/x/net/dns/dnsmessage"
	"netguard/edge/internal/capture"
	"netguard/edge/internal/commands"
	"netguard/edge/internal/config"
	"netguard/edge/internal/executor"
	"netguard/edge/internal/mqtt"
	"netguard/edge/internal/presence"
	"netguard/edge/internal/vectors"
	"netguard/edge/internal/version"
)

type frame struct {
	Done    bool            `json:"done"`
	Command json.RawMessage `json:"command"`
	Mode    string          `json:"mode"`
	Capture bool            `json:"capture"`
}
type event struct {
	Topic string          `json:"topic"`
	Data  json.RawMessage `json:"data"`
}
type publications struct {
	mu      sync.Mutex
	events  []event
	final   chan struct{}
	busy    func() bool
	hadBusy bool
}

func (p *publications) Publish(_ context.Context, topic string, data []byte) error {
	p.mu.Lock()
	p.events = append(p.events, event{topic, append([]byte(nil), data...)})
	if p.busy != nil && p.busy() {
		p.hadBusy = true
	}
	p.mu.Unlock()
	if strings.HasSuffix(topic, "/telemetry") {
		p.final <- struct{}{}
	}
	return nil
}
func write(t *testing.T, dir, name string, v any) {
	t.Helper()
	b, e := json.MarshalIndent(v, "", "  ")
	if e != nil {
		t.Fatal(e)
	}
	p := filepath.Join(dir, name)
	if e = os.WriteFile(p+".tmp", b, 0600); e != nil {
		t.Fatal(e)
	}
	if e = os.Rename(p+".tmp", p); e != nil {
		t.Fatal(e)
	}
}
func tcp(t *testing.T) int {
	t.Helper()
	l, e := net.Listen("tcp", "127.0.0.1:0")
	if e != nil {
		t.Fatal(e)
	}
	t.Cleanup(func() { l.Close() })
	go func() {
		for {
			c, e := l.Accept()
			if e != nil {
				return
			}
			c.Close()
		}
	}()
	return l.Addr().(*net.TCPAddr).Port
}
func dns(t *testing.T, code dnsmessage.RCode) int {
	t.Helper()
	c, e := net.ListenPacket("udp", "127.0.0.1:0")
	if e != nil {
		t.Fatal(e)
	}
	t.Cleanup(func() { c.Close() })
	go func() {
		b := make([]byte, 4096)
		for {
			n, a, e := c.ReadFrom(b)
			if e != nil {
				return
			}
			var q dnsmessage.Message
			if q.Unpack(b[:n]) != nil || len(q.Questions) != 1 {
				continue
			}
			reply := dnsmessage.Message{Header: dnsmessage.Header{ID: q.ID, Response: true, RCode: code, Authoritative: true}, Questions: q.Questions}
			if code == dnsmessage.RCodeSuccess {
				reply.Answers = []dnsmessage.Resource{{Header: dnsmessage.ResourceHeader{Name: q.Questions[0].Name, Type: dnsmessage.TypeA, Class: dnsmessage.ClassINET, TTL: 30}, Body: &dnsmessage.AResource{A: [4]byte{10, 50, 20, 10}}}}
			}
			out, _ := reply.Pack()
			c.WriteTo(out, a)
		}
	}()
	return c.LocalAddr().(*net.UDPAddr).Port
}
func TestMainCommandRoundTrip(t *testing.T) {
	dir := os.Getenv("NG_EDGE_MAIN_ROUNDTRIP_DIR")
	if dir == "" {
		t.Skip("main round-trip bridge not configured")
	}
	if e := os.MkdirAll(dir, 0700); e != nil {
		t.Fatal(e)
	}
	open := tcp(t)
	closedSocket, e := net.Listen("tcp", "127.0.0.1:0")
	if e != nil {
		t.Fatal(e)
	}
	closed := closedSocket.Addr().(*net.TCPAddr).Port
	dnsOK, dnsNX := dns(t, dnsmessage.RCodeSuccess), dns(t, dnsmessage.RCodeNameError)
	tlsServer := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(204) }))
	tlsServer.Config.ErrorLog = log.New(io.Discard, "", 0)
	tlsServer.StartTLS()
	defer tlsServer.Close()
	tlsPort := tlsServer.Listener.Addr().(*net.TCPAddr).Port
	closedSocket.Close() // all other TCP listeners now hold their ports
	hostname := tlsServer.Certificate().DNSNames[0]
	ca := filepath.Join(t.TempDir(), "ca.pem")
	os.WriteFile(ca, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: tlsServer.Certificate().Raw}), 0600)
	ports := []int{open, closed, dnsOK, dnsNX, tlsPort, 22, 80, 443, 8080, 8443}
	policy := commands.Policy{Targets: []commands.Target{{ID: "asset-target", IP: "127.0.0.1", Ports: ports, Vectors: commands.Capabilities(), TLSHostnames: []string{hostname, "mismatch.netguard.local"}}, {ID: "resolver-alias", IP: "127.0.0.1", Ports: []int{dnsOK}, Vectors: []string{"DNS_CHECK"}}, {ID: "lab-doc", IP: "198.51.100.7", Ports: []int{8080}, Vectors: commands.Capabilities()}}}
	b, _ := json.Marshal(policy)
	pf := filepath.Join(t.TempDir(), "policy.json")
	os.WriteFile(pf, b, 0600)
	policy, e = commands.LoadPolicy(pf)
	if e != nil {
		t.Fatal(e)
	}
	helper := os.Getenv("NG_EDGE_CAPTURE_HELPER")
	topics := mqtt.NodeTopics(config.MQTTConfig{Profile: "backend", NodeID: "edge-test"})
	write(t, dir, "inventory.json", map[string]any{"nodeId": "edge-test", "open": open, "closed": closed, "dns": dnsOK, "nxdomain": dnsNX, "tls": tlsPort, "hostname": hostname, "capabilities": commands.Capabilities(), "captureAvailable": helper != "", "commandTopic": topics.Command, "heartbeatTopic": topics.Heartbeat, "idleHeartbeat": presence.Heartbeat{NodeID: "edge-test", Status: "ACTIVE", FirmwareVersion: version.Version, UptimeMS: 1}})
	overall, cancelAll := context.WithTimeout(context.Background(), 4*time.Minute)
	defer cancelAll()
	for i := 0; i < 128; i++ {
		var f frame
		for {
			data, err := os.ReadFile(filepath.Join(dir, fmt.Sprintf("%03d.command.json", i)))
			if err == nil {
				if err = json.Unmarshal(data, &f); err != nil {
					t.Fatal(err)
				}
				break
			}
			select {
			case <-overall.Done():
				t.Fatal("bridge timed out")
			case <-time.After(20 * time.Millisecond):
			}
		}
		if f.Done {
			return
		}
		c, parseErr := commands.Parse(f.Command)
		if f.Mode == "validate-only" {
			if parseErr == nil {
				parseErr = policy.Validate(c, "edge-test", time.Now())
			}
			errText := ""
			if parseErr != nil {
				errText = parseErr.Error()
			}
			write(t, dir, fmt.Sprintf("%03d.result.json", i), map[string]any{"admissionError": errText, "calls": 0})
			continue
		}
		var calls atomic.Int32
		var captureBytes atomic.Int64
		var worker *executor.Executor
		run := func(ctx context.Context, c commands.Command) vectors.Result {
			calls.Add(1)
			r, _ := vectors.New(ca)
			if f.Mode == "untrusted" {
				r, _ = vectors.New("")
			}
			if f.Mode == "timeout" {
				r.Dial = func(ctx context.Context, _, _ string) (net.Conn, error) { <-ctx.Done(); return nil, ctx.Err() }
			}
			if !f.Capture {
				return r.Execute(ctx, c)
			}
			if helper == "" {
				t.Error("capture helper required")
				return vectors.Result{Status: "ERROR"}
			}
			m, e := capture.New(filepath.Join(t.TempDir(), "pcap"), helper, "lo")
			if e != nil {
				t.Error(e)
				return vectors.Result{Status: "ERROR"}
			}
			cr := capture.Runner{Manager: m, Policy: policy, NodeID: "edge-test", Vector: r.Execute}
			result := cr.Execute(ctx, c)
			if result.LocalCapture != nil {
				data, _ := os.ReadFile(result.LocalCapture.Path)
				if capture.ValidatePCAP(data) != nil {
					t.Error("invalid capture")
				}
				captureBytes.Store(int64(len(data)))
				os.WriteFile(filepath.Join(dir, "edge09-main.pcap"), data, 0600)
			}
			return result
		}
		pub := &publications{final: make(chan struct{}, 1)}
		worker = executor.New("edge-test", policy, 8, pub, run, slog.New(slog.NewTextHandler(io.Discard, nil)))
		pub.busy = worker.Busy
		ctx, cancel := context.WithCancel(overall)
		done := make(chan struct{})
		go func() { defer close(done); worker.Run(ctx) }()
		err := worker.Submit(ctx, f.Command)
		errText := ""
		if err != nil {
			errText = err.Error()
		} else {
			if e := worker.Submit(ctx, f.Command); e != nil {
				t.Error(e)
			}
			select {
			case <-pub.final:
			case <-time.After(20 * time.Second):
				cancel()
				t.Fatal("no telemetry from executor")
			}
			for worker.Busy() {
				select {
				case <-ctx.Done():
					t.Fatal(ctx.Err())
				case <-time.After(time.Millisecond):
				}
			}
		}
		cancel()
		<-done
		status := "ACTIVE"
		if pub.hadBusy {
			status = "EXECUTING"
		}
		hb := presence.Heartbeat{NodeID: "edge-test", Status: status, FirmwareVersion: version.Version, UptimeMS: 1}
		pub.mu.Lock()
		events := append([]event(nil), pub.events...)
		pub.mu.Unlock()
		write(t, dir, fmt.Sprintf("%03d.result.json", i), map[string]any{"admissionError": errText, "events": events, "calls": calls.Load(), "busyHeartbeat": hb, "idleHeartbeat": presence.Heartbeat{NodeID: "edge-test", Status: "ACTIVE", FirmwareVersion: version.Version, UptimeMS: 2}, "captureBytes": captureBytes.Load()})
	}
	t.Fatal("bridge case limit reached")
}
