package config

import (
	"os"
	"path/filepath"
	"testing"
)

func TestOutboxLimitsAndStrictConfiguration(t *testing.T) {
	for _, raw := range []string{`null`, `{"enabled":null}`, `{"enabled":"true"}`, `{"enabled":false,"unknown":1}`, `{"maxBytes":1.5}`, `{"directory":3}`, `{"enabled":true,"enabled":false}`} {
		if _, err := parseOutbox([]byte(raw)); err == nil {
			t.Fatalf("accepted %s", raw)
		}
	}
	c, err := parseOutbox([]byte(`{"enabled":true,"directory":"state/outbox"}`))
	if err != nil || c.Validate() != nil || c.MaxBytes != 67108864 || c.MaxEntries != 2048 || c.MaxPending != 64 {
		t.Fatal(c, err)
	}
	for _, edit := range []func(*OutboxConfig){func(c *OutboxConfig) { c.MaxBytes = 1 }, func(c *OutboxConfig) { c.MaxBytes = 1 << 31 }, func(c *OutboxConfig) { c.MaxEntries = 0 }, func(c *OutboxConfig) { c.MaxPending = c.MaxEntries + 1 }, func(c *OutboxConfig) { c.Directory = "" }} {
		bad := c
		edit(&bad)
		if bad.Validate() == nil {
			t.Fatal(bad)
		}
	}
	if (ExecutionConfig{Outbox: &c}).Validate() == nil {
		t.Fatal("outbox accepted without executor")
	}
	c.MaxBytes = 128 * 1024
	if (ExecutionConfig{Enabled: true, Outbox: &c, Upload: &UploadConfig{Enabled: true}}).Validate() == nil {
		t.Fatal("insufficient PCAP reservation accepted")
	}
	file := filepath.Join(t.TempDir(), "config.json")
	if err = os.WriteFile(file, []byte(`{"execution":{"enabled":false,"outbox":{"enabled":false,"directory":"state/outbox"}}}`), 0600); err != nil {
		t.Fatal(err)
	}
	cfg, err := Load(file)
	if err != nil || cfg.Execution.Outbox.Directory != filepath.Join(filepath.Dir(file), "state/outbox") {
		t.Fatal(cfg, err)
	}
}
