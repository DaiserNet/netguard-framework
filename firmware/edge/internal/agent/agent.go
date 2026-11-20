// Package agent owns process and transport lifecycle without executing commands.
package agent

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"netguard/edge/internal/config"
	"netguard/edge/internal/mqtt"
	"netguard/edge/internal/version"
)

// Transport is the boundary for later presence/results modules and test doubles.
type Transport interface {
	AwaitReady(context.Context) error
	Publish(context.Context, string, []byte) error
	Messages() <-chan mqtt.Message
	Failure() <-chan struct{}
	Err() error
	Close(context.Context) error
}

func Run(ctx context.Context, logger *slog.Logger, info version.Info, cfg *config.MQTTConfig, probe bool) (runErr error) {
	enabled := cfg != nil && cfg.Enabled
	logger.Info("agent_started", "version", info.Version, "commit", info.Commit,
		"go", info.GoVersion, "os", info.OS, "arch", info.Arch,
		"scope", "EDGE-02", "networking_enabled", enabled)
	defer func() {
		reason := "completed"
		if ctx.Err() != nil {
			reason = ctx.Err().Error()
		}
		if runErr != nil {
			reason = runErr.Error()
		}
		logger.Info("agent_stopped", "reason", reason)
	}()
	if !enabled {
		<-ctx.Done()
		return nil
	}
	client, err := mqtt.New(ctx, *cfg, logger)
	if err != nil {
		return err
	}
	return runTransport(ctx, logger, client, *cfg, probe)
}

func runTransport(ctx context.Context, logger *slog.Logger, transport Transport, cfg config.MQTTConfig, probe bool) (runErr error) {
	defer func() {
		stop, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if err := transport.Close(stop); err != nil && runErr == nil {
			runErr = err
		}
	}()
	if probe {
		if cfg.Profile != "lite" {
			return errors.New("MQTT_PROBE_REQUIRES_LITE_PROFILE")
		}
		op, cancel := context.WithTimeout(ctx, 15*time.Second)
		defer cancel()
		if err := transport.AwaitReady(op); err != nil {
			if transport.Err() != nil {
				return transport.Err()
			}
			return errors.New("MQTT_PROBE_NOT_READY")
		}
		id := make([]byte, 12)
		if _, err := rand.Read(id); err != nil {
			return errors.New("MQTT_PROBE_RANDOM_FAILED")
		}
		probeID := hex.EncodeToString(id)
		payload, _ := json.Marshal(struct {
			Kind    string `json:"kind"`
			ProbeID string `json:"probeId"`
		}{"ng-edge-transport-probe", probeID})
		if err := transport.Publish(op, mqtt.NodeTopics(cfg).ProbeResult, payload); err != nil {
			return err
		}
		logger.Info("mqtt_probe_complete", "probe_id", probeID)
		return nil
	}
	for {
		select {
		case <-ctx.Done():
			return nil
		case <-transport.Failure():
			return transport.Err()
		case message := <-transport.Messages():
			logger.Info("mqtt_message_received", "topic", message.Topic, "bytes", len(message.Payload),
				"payload_sha256", fmt.Sprintf("%x", sha256.Sum256(message.Payload)), "executed", false)
		}
	}
}
