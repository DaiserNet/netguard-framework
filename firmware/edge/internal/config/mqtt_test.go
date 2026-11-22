package config

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func validMQTT() MQTTConfig {
	return MQTTConfig{Enabled: true, Profile: "lite", BrokerURL: "tls://192.168.50.10:8883", NodeID: "NG-EDGE-DEV", ClientID: "edge-test-client", Username: "ng-edge-dev", PasswordFile: "secrets/password.txt", CAFile: "certs/ca.crt"}
}

func TestMQTTValidation(t *testing.T) {
	for _, tc := range []struct {
		name   string
		change func(*MQTTConfig)
		valid  bool
	}{
		{"valid lite", func(*MQTTConfig) {}, true},
		{"mqtts", func(c *MQTTConfig) { c.BrokerURL = "mqtts://192.168.50.10:8883" }, true},
		{"plaintext", func(c *MQTTConfig) { c.BrokerURL = "mqtt://192.168.50.10:1883" }, false},
		{"embedded credentials", func(c *MQTTConfig) { c.BrokerURL = "tls://user:private-value@192.168.50.10:8883" }, false},
		{"missing port", func(c *MQTTConfig) { c.BrokerURL = "tls://192.168.50.10" }, false},
		{"invalid port", func(c *MQTTConfig) { c.BrokerURL = "tls://192.168.50.10:70000" }, false},
		{"path", func(c *MQTTConfig) { c.BrokerURL += "/other" }, false},
		{"query", func(c *MQTTConfig) { c.BrokerURL += "?password=private-value" }, false},
		{"fragment", func(c *MQTTConfig) { c.BrokerURL += "#private-value" }, false},
		{"other node", func(c *MQTTConfig) { c.NodeID = "NG-MICRO-DEV" }, false},
		{"other user", func(c *MQTTConfig) { c.Username = "ng-micro-dev" }, false},
		{"wildcard client", func(c *MQTTConfig) { c.ClientID = "invalid/#" }, false},
		{"missing secret", func(c *MQTTConfig) { c.PasswordFile = "" }, false},
		{"missing CA", func(c *MQTTConfig) { c.CAFile = "" }, false},
		{"key without cert", func(c *MQTTConfig) { c.ClientKeyFile = "key.pem" }, false},
		{"unknown profile", func(c *MQTTConfig) { c.Profile = "production" }, false},
		{"backend without mTLS", func(c *MQTTConfig) { c.Profile = "backend"; c.NodeID = "edge-test"; c.Username = "edge-test" }, false},
		{"backend", func(c *MQTTConfig) {
			c.Profile = "backend"
			c.NodeID = "edge-test"
			c.Username = "edge-test"
			c.ClientCertFile = "client.crt"
			c.ClientKeyFile = "client.key"
		}, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			c := validMQTT()
			tc.change(&c)
			err := c.Validate()
			if (err == nil) != tc.valid {
				t.Fatalf("unexpected validation result: %v", err)
			}
			if err != nil && strings.Contains(err.Error(), "private-value") {
				t.Fatal("value leaked")
			}
		})
	}
}

func TestMQTTJSONAndRelativeFiles(t *testing.T) {
	for _, raw := range []string{`{"mqtt":null}`, `{"mqtt":[]}`, `{"mqtt":{"enabled":null}}`, `{"mqtt":{"enabled":1}}`, `{"mqtt":{"enabled":false,"enabled":true}}`, `{"mqtt":{"password":"private-value"}}`, `{"mqtt":{"enabled":false,"unknown":0}}`} {
		if _, err := parse([]byte(raw)); err == nil {
			t.Fatal("invalid mqtt JSON accepted")
		} else if strings.Contains(err.Error(), "private-value") {
			t.Fatal("secret leaked")
		}
	}
	path := filepath.Join(t.TempDir(), "config.json")
	data, err := json.Marshal(Config{LogLevel: "info", LogFormat: "json", MQTT: ptrMQTT(validMQTT())})
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, data, 0600); err != nil {
		t.Fatal(err)
	}
	cfg, err := Load(path)
	if err != nil {
		t.Fatal(err)
	}
	if cfg.MQTT.CAFile != filepath.Join(filepath.Dir(path), "certs/ca.crt") || cfg.MQTT.PasswordFile != filepath.Join(filepath.Dir(path), "secrets/password.txt") {
		t.Fatal("paths not relative to config file")
	}
}

func ptrMQTT(c MQTTConfig) *MQTTConfig { return &c }
