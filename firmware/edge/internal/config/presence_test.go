package config

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func validPresence() PresenceConfig {
	return PresenceConfig{Enabled: true, NodeID: "NG-EDGE-DEV", IdentityFile: "state/node-id", InterfaceName: "end0", LogicalSegment: "laboratorio-b", RegisterURL: "http://192.168.50.10:3000/api/v1/nodes/register"}
}
func TestPresenceConfiguration(t *testing.T) {
	for _, tc := range []struct {
		name   string
		change func(*PresenceConfig)
		valid  bool
	}{
		{"valid", func(*PresenceConfig) {}, true},
		{"HTTPS", func(c *PresenceConfig) { c.RegisterURL = "https://192.168.50.10:3000/api/v1/nodes/register" }, true},
		{"missing identity", func(c *PresenceConfig) { c.IdentityFile = "" }, false},
		{"bad identity", func(c *PresenceConfig) { c.NodeID = "bad/id" }, false},
		{"missing interface", func(c *PresenceConfig) { c.InterfaceName = "" }, false},
		{"forbidden segment", func(c *PresenceConfig) { c.LogicalSegment = "INTERNET" }, false},
		{"untrimmed segment", func(c *PresenceConfig) { c.LogicalSegment = " laboratorio-b " }, false},
		{"credentials", func(c *PresenceConfig) {
			c.RegisterURL = "http://secret:secret@192.168.50.10:3000/api/v1/nodes/register"
		}, false},
		{"wrong endpoint", func(c *PresenceConfig) { c.RegisterURL = "http://192.168.50.10:3000/api/lab/register" }, false},
		{"query", func(c *PresenceConfig) { c.RegisterURL += "?token=secret" }, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p := validPresence()
			tc.change(&p)
			if (p.Validate() == nil) != tc.valid {
				t.Fatal("unexpected configuration validation")
			}
		})
	}
	for _, data := range []string{`{"presence":null}`, `{"presence":{"enabled":1}}`, `{"presence":{"enabled":false,"enabled":true}}`, `{"presence":{"unknown":"secret"}}`} {
		if _, err := parse([]byte(data)); err == nil {
			t.Fatal("invalid presence JSON accepted")
		}
	}
	p := validPresence()
	mqtt := validMQTT()
	mqtt.NodeID = "OTHER-NODE"
	mqtt.Profile = "backend"
	mqtt.Username = mqtt.NodeID
	mqtt.ClientCertFile = "cert"
	mqtt.ClientKeyFile = "key"
	if err := (Config{LogLevel: "info", LogFormat: "json", MQTT: &mqtt, Presence: &p}).Validate(); err == nil {
		t.Fatal("MQTT/HTTP identities diverged")
	}
	data, err := json.Marshal(Config{LogLevel: "info", LogFormat: "json", Presence: &p})
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(t.TempDir(), "presence.json")
	if err := os.WriteFile(path, data, 0600); err != nil {
		t.Fatal(err)
	}
	cfg, err := Load(path)
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Presence.IdentityFile != filepath.Join(filepath.Dir(path), "state/node-id") {
		t.Fatal("identity path not relative to config")
	}
}
