package logging

import (
	"bytes"
	"encoding/json"
	"strings"
	"testing"

	"netguard/edge/internal/config"
)

func TestStructuredLoggingAndFiltering(t *testing.T) {
	var out bytes.Buffer
	logger, err := New(&out, config.Config{LogLevel: "warn", LogFormat: "json"})
	if err != nil {
		t.Fatal(err)
	}
	logger.Info("hidden")
	logger.Warn("visible", "scope", "EDGE-01")
	var record map[string]any
	if err := json.Unmarshal(out.Bytes(), &record); err != nil {
		t.Fatal(err)
	}
	if record["level"] != "WARN" || record["component"] != "ng-edge" ||
		record["msg"] != "visible" || record["scope"] != "EDGE-01" {
		t.Fatalf("unexpected log record: %v", record)
	}
}

func TestTextAndInvalidConfiguration(t *testing.T) {
	var out bytes.Buffer
	logger, err := New(&out, config.Config{LogLevel: "debug", LogFormat: "text"})
	if err != nil {
		t.Fatal(err)
	}
	logger.Debug("visible")
	if !strings.Contains(out.String(), "level=DEBUG") {
		t.Fatalf("missing debug record: %s", out.String())
	}
	if _, err := New(&out, config.Config{}); err == nil {
		t.Fatal("invalid logger configuration accepted")
	}
}
