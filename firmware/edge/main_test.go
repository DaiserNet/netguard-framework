package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/synctest"

	"netguard/edge/internal/config"
	"netguard/edge/internal/version"
)

func TestCLI(t *testing.T) {
	for _, tc := range []struct {
		name string
		args []string
		code int
		want string
	}{
		{"help", []string{"--help"}, 0, "Usage of ng-edge"},
		{"version without config", []string{"--version", "--config=missing.json"}, 0, "version=" + version.Version},
		{"default config", []string{"--check-config"}, 0, "configuration OK"},
		{"missing config", []string{"--config=" + filepath.Join(t.TempDir(), "missing.json")}, 2, "configuration error"},
		{"unknown flag", []string{"--unknown"}, 2, "flag provided but not defined"},
		{"positional", []string{"unexpected"}, 2, "positional arguments"},
		{"negative duration", []string{"--run-for=-1s"}, 2, "run-for must be non-negative"},
		{"invalid duration", []string{"--run-for=forever"}, 2, "invalid value"},
		{"probe without transport", []string{"--mqtt-probe"}, 2, "mqtt-probe requires"},
		{"identity without presence", []string{"--init-identity"}, 2, "enabled presence"},
		{"register without presence", []string{"--register-only"}, 2, "enabled presence"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var out, errOut bytes.Buffer
			if code := run(context.Background(), tc.args, &out, &errOut); code != tc.code {
				t.Fatalf("exit=%d, want=%d; %s", code, tc.code, errOut.String())
			}
			if !strings.Contains(out.String()+errOut.String(), tc.want) {
				t.Fatalf("missing %q in stdout=%q stderr=%q", tc.want, out.String(), errOut.String())
			}
		})
	}
}

func TestIdentityCLIWithoutNetwork(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "presence.json")
	cfg := config.Config{LogLevel: "info", LogFormat: "json", Presence: &config.PresenceConfig{Enabled: true, NodeID: "NG-EDGE-DEV", IdentityFile: "node-id", InterfaceName: "unused", LogicalSegment: "laboratorio-b", RegisterURL: "http://127.0.0.1:1/api/v1/nodes/register"}}
	data, _ := json.Marshal(cfg)
	if err := os.WriteFile(path, data, 0600); err != nil {
		t.Fatal(err)
	}
	for _, expected := range []string{"created=true", "created=false"} {
		var out, errOut bytes.Buffer
		if code := run(context.Background(), []string{"--config=" + path, "--init-identity"}, &out, &errOut); code != 0 || !strings.Contains(out.String(), expected) || errOut.Len() != 0 {
			t.Fatalf("identity init failed: %d %s %s", code, out.String(), errOut.String())
		}
	}
}

func TestLifecycle(t *testing.T) {
	canceled, cancel := context.WithCancel(context.Background())
	cancel()
	for _, tc := range []struct {
		name   string
		ctx    context.Context
		args   []string
		reason string
	}{
		{"cancel", canceled, nil, "context canceled"},
		{"finite run", context.Background(), []string{"--run-for=1ms"}, "context deadline exceeded"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var out, errOut bytes.Buffer
			if code := run(tc.ctx, tc.args, &out, &errOut); code != 0 || errOut.Len() != 0 {
				t.Fatalf("exit=%d, stderr=%s", code, errOut.String())
			}
			decoder := json.NewDecoder(&out)
			var start, stop map[string]any
			if err := decoder.Decode(&start); err != nil {
				t.Fatal(err)
			}
			if err := decoder.Decode(&stop); err != nil {
				t.Fatal(err)
			}
			if start["msg"] != "agent_started" || start["networking_enabled"] != false ||
				start["scope"] != "EDGE-14" || start["arch"] != version.Current().Arch ||
				stop["msg"] != "agent_stopped" || stop["reason"] != tc.reason {
				t.Fatalf("unexpected lifecycle: %v / %v", start, stop)
			}
			if err := decoder.Decode(new(any)); err != io.EOF {
				t.Fatal("unexpected extra log data")
			}
		})
	}
}

func TestResourceLoggingThroughCLI(t *testing.T) {
	path := filepath.Join(t.TempDir(), "config.json")
	if err := os.WriteFile(path, []byte(`{"resourceLogIntervalSeconds":5}`), 0600); err != nil {
		t.Fatal(err)
	}
	synctest.Test(t, func(t *testing.T) {
		var out, errOut bytes.Buffer
		if code := run(context.Background(), []string{"--config=" + path, "--run-for=11s"}, &out, &errOut); code != 0 || errOut.Len() != 0 {
			t.Fatalf("exit=%d, stderr=%s", code, errOut.String())
		}
		if n := strings.Count(out.String(), `"msg":"runtime_resources"`); n != 2 {
			t.Fatalf("expected two periodic samples before shutdown, got %d: %s", n, out.String())
		}
		if !strings.Contains(out.String(), `"heap_objects_bytes":`) || !strings.Contains(out.String(), `"goroutines":`) {
			t.Fatal("resource sample missing runtime measurements")
		}
	})
}

func TestInvalidConfigDoesNotStartAgent(t *testing.T) {
	path := filepath.Join(t.TempDir(), "invalid.json")
	if err := os.WriteFile(path, []byte(`{"logLevel":"trace"}`), 0600); err != nil {
		t.Fatal(err)
	}
	var out, errOut bytes.Buffer
	if code := run(context.Background(), []string{"--config=" + path}, &out, &errOut); code != 2 || out.Len() != 0 {
		t.Fatalf("invalid config started agent: exit=%d stdout=%s", code, out.String())
	}
}

type failingWriter struct{}

func (failingWriter) Write([]byte) (int, error) { return 0, errors.New("closed output") }

func TestInformationalOutputFailure(t *testing.T) {
	for _, arg := range []string{"--version", "--check-config"} {
		if code := run(context.Background(), []string{arg}, failingWriter{}, io.Discard); code != 1 {
			t.Fatalf("%s: exit=%d; want 1", arg, code)
		}
	}
}
