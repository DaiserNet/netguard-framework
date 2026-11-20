package mqtt

import (
	"context"
	"os"
	"testing"
	"time"

	"netguard/edge/internal/config"
)

// Explicit opt-in: these tests connect only to the configured Lite broker.
// They never stop/restart a container, publish a heartbeat or register a node.
func TestEMQXLite(t *testing.T) {
	path := os.Getenv("NG_EDGE_LITE_CONFIG")
	if path == "" {
		t.Skip("set NG_EDGE_LITE_CONFIG to opt in to real EMQX tests")
	}
	load := func(path string) config.MQTTConfig {
		t.Helper()
		cfg, err := config.Load(path)
		if err != nil {
			t.Fatal(err)
		}
		if cfg.MQTT == nil || !cfg.MQTT.Enabled || cfg.MQTT.Profile != "lite" {
			t.Fatal("enabled lite profile required")
		}
		cfg.MQTT.ClientID += "-go-test"
		return *cfg.MQTT
	}
	cfg := load(path)
	t.Run("QoS1AndReconnect", func(t *testing.T) {
		c, _ := startClient(t, cfg)
		ready(t, c)
		if err := c.Publish(context.Background(), NodeTopics(cfg).ProbeResult, []byte(`{"kind":"ng-edge-transport-probe","probeId":"go-emqx-integration"}`)); err != nil {
			t.Fatal(err)
		}
		c.stateMu.Lock()
		generation := c.generation
		c.stateMu.Unlock()
		// Paho's test hook drops only this test client's connection. No shared
		// broker outage or network/firewall modification is needed.
		c.manager.TerminateConnectionForTest()
		deadline := time.NewTimer(12 * time.Second)
		defer deadline.Stop()
		tick := time.NewTicker(20 * time.Millisecond)
		defer tick.Stop()
		for {
			c.stateMu.Lock()
			restored := c.generation > generation && c.ready
			c.stateMu.Unlock()
			if restored {
				break
			}
			select {
			case <-deadline.C:
				t.Fatal("MQTT subscription not restored after own socket drop")
			case <-tick.C:
			}
		}
		if err := c.Publish(context.Background(), NodeTopics(cfg).ProbeResult, []byte(`{"kind":"ng-edge-transport-probe","probeId":"go-emqx-after-reconnect"}`)); err != nil {
			t.Fatal(err)
		}
		t.Log("MQTT5/TLS, QoS1 publish and resubscribe after own socket drop confirmed")
	})
	for _, tc := range []struct{ name, env, code string }{
		{"WrongCA", "NG_EDGE_LITE_BAD_CA_CONFIG", "MQTT_TLS_VERIFY_FAILED"},
		{"WrongPassword", "NG_EDGE_LITE_BAD_PASSWORD_CONFIG", "MQTT_AUTH_REJECTED"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			path := os.Getenv(tc.env)
			if path == "" {
				t.Skip("negative configuration not provided")
			}
			c, _ := startClient(t, load(path))
			ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
			defer cancel()
			err := c.AwaitReady(ctx)
			if err == nil || err.Error() != tc.code {
				t.Fatalf("expected %s, got %v", tc.code, err)
			}
		})
	}
}
