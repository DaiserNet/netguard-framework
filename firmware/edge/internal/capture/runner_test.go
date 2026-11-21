package capture

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"netguard/edge/internal/commands"
	"netguard/edge/internal/vectors"
)

func runner(t *testing.T, manager *Manager, c commands.Command, vector func(context.Context, commands.Command) vectors.Result) *Runner {
	t.Helper()
	return &Runner{Manager: manager, NodeID: c.NodeID,
		Policy: commands.Policy{Targets: []commands.Target{{ID: c.TargetID, IP: c.TargetIP, Ports: c.Ports(), Vectors: commands.Capabilities()}}},
		Vector: vector, Logger: slog.New(slog.NewJSONHandler(io.Discard, nil))}
}

func TestCaptureBeforeVectorAndCloseOnVectorFailure(t *testing.T) {
	for _, mode := range []string{"denied", "idle"} {
		t.Run(mode, func(t *testing.T) {
			m := fakeManager(t, mode)
			c := testCommand()
			calls := 0
			r := runner(t, m, c, func(context.Context, commands.Command) vectors.Result {
				calls++
				if !m.active {
					t.Fatal("vector started without active capture")
				}
				return vectors.Result{Status: "REFUSED", Error: "TCP_RST", Metrics: map[string]any{}}
			})
			result := r.Execute(context.Background(), c)
			if mode == "denied" {
				if calls != 0 || result.Error != "CAPTURE_PERMISSION_DENIED" {
					t.Fatal(calls, result)
				}
			} else {
				if calls != 1 || result.Status != "REFUSED" || m.active {
					t.Fatal(calls, result)
				}
				files, _ := os.ReadDir(m.Directory)
				if len(files) != 1 {
					t.Fatal("capture was not retained")
				}
				b, _ := os.ReadFile(filepath.Join(m.Directory, files[0].Name()))
				if ValidatePCAP(b) != nil {
					t.Fatal("unreadable capture after vector error")
				}
				if !strings.Contains(files[0].Name(), c.NodeID+"-"+c.ExecutionID) {
					t.Fatal("uncorrelated capture")
				}
			}
		})
	}
}

func TestRunnerRejectsUnauthorizedBeforeCapture(t *testing.T) {
	m := fakeManager(t, "idle")
	c := testCommand()
	r := runner(t, m, c, func(context.Context, commands.Command) vectors.Result {
		t.Fatal("unauthorized vector traffic")
		return vectors.Result{}
	})
	r.Policy.Targets[0].Ports = []int{443}
	result := r.Execute(context.Background(), c)
	files, _ := os.ReadDir(m.Directory)
	if result.Error != "PORT_NOT_AUTHORIZED" || len(files) != 0 {
		t.Fatal(result, files)
	}
}

func TestRunnerCancellationClosesCapture(t *testing.T) {
	m := fakeManager(t, "idle")
	c := testCommand()
	started := make(chan struct{})
	r := runner(t, m, c, func(ctx context.Context, _ commands.Command) vectors.Result {
		close(started)
		<-ctx.Done()
		return vectors.Result{Status: "ERROR", Error: "CANCELED", Metrics: map[string]any{}}
	})
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	done := make(chan vectors.Result, 1)
	go func() { done <- r.Execute(ctx, c) }()
	select {
	case <-started:
	case <-time.After(4 * time.Second):
		t.Fatal("capture did not become ready")
	}
	cancel()
	select {
	case result := <-done:
		if result.Error != "CANCELED" || m.active {
			t.Fatal(result)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("capture did not close after cancellation")
	}
	files, _ := os.ReadDir(m.Directory)
	if len(files) != 1 {
		t.Fatal("lost completed PCAP header on cancellation")
	}
	b, _ := os.ReadFile(filepath.Join(m.Directory, files[0].Name()))
	if ValidatePCAP(b) != nil {
		t.Fatal("incomplete file after cancellation")
	}
}

func TestRealAuthorizedTCPVectorCapturesLocally(t *testing.T) {
	helper := os.Getenv("NG_EDGE_CAPTURE_HELPER")
	if helper == "" {
		t.Skip("set NG_EDGE_CAPTURE_HELPER for real TCP + libpcap integration")
	}
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	go func() {
		for {
			conn, err := l.Accept()
			if err != nil {
				return
			}
			conn.Close()
		}
	}()
	c := testCommand()
	port := l.Addr().(*net.TCPAddr).Port
	c.Port = &port
	m, err := New(filepath.Join(t.TempDir(), "pcaps"), helper, "lo")
	if err != nil {
		t.Fatal(err)
	}
	v, _ := vectors.New("")
	r := runner(t, m, c, v.Execute)
	result := r.Execute(context.Background(), c)
	if result.Status != "SUCCESS" || result.ObservedResult != "ALLOWED" {
		t.Fatal(result)
	}
	files, _ := os.ReadDir(m.Directory)
	if len(files) != 1 {
		t.Fatal(files)
	}
	path := filepath.Join(m.Directory, files[0].Name())
	b, _ := os.ReadFile(path)
	if len(b) <= 24 || ValidatePCAP(b) != nil {
		t.Fatal("missing TCP packets")
	}
	decoded, err := exec.Command(helper, "-nn", "-r", path).Output()
	if err != nil || len(decoded) == 0 {
		t.Fatal("libpcap could not read capture", err)
	}
	serialized, _ := json.Marshal(result)
	if strings.Contains(string(serialized), m.Directory) || strings.Contains(string(serialized), "pcapEvidence") || strings.Contains(string(serialized), "sha256") {
		t.Fatal("local capture leaked into evidence delivery telemetry")
	}
	if dir := os.Getenv("NG_EDGE_TEST_ARTIFACT_DIR"); dir != "" {
		if err := os.MkdirAll(dir, 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, "tcp-vector.pcap"), b, 0600); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, "tcp-vector.json"), serialized, 0600); err != nil {
			t.Fatal(err)
		}
	}
}
