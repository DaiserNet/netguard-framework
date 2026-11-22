// Package config loads bounded local configuration without logging its values.
package config

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
)

const MaxFileBytes = 8192

type Config struct {
	LogLevel                   string           `json:"logLevel"`
	LogFormat                  string           `json:"logFormat"`
	ResourceLogIntervalSeconds int              `json:"resourceLogIntervalSeconds,omitempty"`
	MQTT                       *MQTTConfig      `json:"mqtt,omitempty"`
	Presence                   *PresenceConfig  `json:"presence,omitempty"`
	Execution                  *ExecutionConfig `json:"execution,omitempty"`
}

func Defaults() Config {
	return Config{LogLevel: "info", LogFormat: "json"}
}

// Load uses defaults only when no file was requested. An explicit missing or
// invalid file is fatal, so deployment mistakes cannot be silently ignored.
func Load(path string) (Config, error) {
	if path == "" {
		return Defaults(), nil
	}
	f, err := os.Open(path)
	if err != nil {
		return Config{}, fmt.Errorf("open config: %w", err)
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return Config{}, fmt.Errorf("stat config: %w", err)
	}
	if !info.Mode().IsRegular() {
		return Config{}, errors.New("config must be a regular file")
	}
	data, err := io.ReadAll(io.LimitReader(f, MaxFileBytes+1))
	if err != nil {
		return Config{}, fmt.Errorf("read config: %w", err)
	}
	if len(data) > MaxFileBytes {
		return Config{}, fmt.Errorf("config exceeds %d bytes", MaxFileBytes)
	}
	cfg, err := parse(data)
	if err == nil && cfg.MQTT != nil {
		base := filepath.Dir(path)
		for _, field := range []*string{&cfg.MQTT.CAFile, &cfg.MQTT.PasswordFile, &cfg.MQTT.ClientCertFile, &cfg.MQTT.ClientKeyFile} {
			if *field != "" && !filepath.IsAbs(*field) {
				*field = filepath.Join(base, *field)
			}
		}
	}
	if err == nil && cfg.Presence != nil && cfg.Presence.IdentityFile != "" && !filepath.IsAbs(cfg.Presence.IdentityFile) {
		cfg.Presence.IdentityFile = filepath.Join(filepath.Dir(path), cfg.Presence.IdentityFile)
	}
	if err == nil && cfg.Execution != nil {
		if cfg.Execution.Outbox != nil && cfg.Execution.Outbox.Directory != "" && !filepath.IsAbs(cfg.Execution.Outbox.Directory) {
			cfg.Execution.Outbox.Directory = filepath.Join(filepath.Dir(path), cfg.Execution.Outbox.Directory)
		}
		if cfg.Execution.Upload != nil {
			for _, field := range []*string{&cfg.Execution.Upload.CAFile, &cfg.Execution.Upload.TokenFile} {
				if *field != "" && !filepath.IsAbs(*field) {
					*field = filepath.Join(filepath.Dir(path), *field)
				}
			}
		}
		for _, field := range []*string{&cfg.Execution.PolicyFile, &cfg.Execution.CAFile} {
			if *field != "" && !filepath.IsAbs(*field) {
				*field = filepath.Join(filepath.Dir(path), *field)
			}
		}
		if cfg.Execution.Capture != nil && cfg.Execution.Capture.Directory != "" && !filepath.IsAbs(cfg.Execution.Capture.Directory) {
			cfg.Execution.Capture.Directory = filepath.Join(filepath.Dir(path), cfg.Execution.Capture.Directory)
		}
	}
	return cfg, err
}

func parse(data []byte) (Config, error) {
	cfg := Defaults()
	err := object(data, func(key string, raw json.RawMessage) error {
		if key == "execution" {
			execution, err := parseExecution(raw)
			if err != nil {
				return err
			}
			cfg.Execution = &execution
			return nil
		}
		if key == "presence" {
			presence, err := parsePresence(raw)
			if err != nil {
				return err
			}
			cfg.Presence = &presence
			return nil
		}
		if key == "mqtt" {
			mqtt, err := parseMQTT(raw)
			if err != nil {
				return err
			}
			cfg.MQTT = &mqtt
			return nil
		}
		if key == "resourceLogIntervalSeconds" {
			var interval *int
			if err := json.Unmarshal(raw, &interval); err != nil || interval == nil {
				return errors.New("resourceLogIntervalSeconds must be an integer")
			}
			cfg.ResourceLogIntervalSeconds = *interval
			return nil
		}
		if key != "logLevel" && key != "logFormat" {
			return errors.New("unknown config field; allowed: logLevel, logFormat, resourceLogIntervalSeconds, mqtt, presence, execution")
		}
		text, err := stringValue(raw)
		if err != nil {
			return fmt.Errorf("%s must be a string", key)
		}
		if key == "logLevel" {
			cfg.LogLevel = text
		} else {
			cfg.LogFormat = text
		}
		return nil
	})
	if err != nil {
		return Config{}, err
	}
	if err := cfg.Validate(); err != nil {
		return Config{}, err
	}
	return cfg, nil
}

func stringValue(raw json.RawMessage) (string, error) {
	var value any
	if err := json.Unmarshal(raw, &value); err != nil {
		return "", err
	}
	text, ok := value.(string)
	if !ok {
		return "", errors.New("expected string")
	}
	return text, nil
}

func object(data []byte, assign func(string, json.RawMessage) error) error {
	decoder := json.NewDecoder(bytes.NewReader(data))
	// Read fields explicitly to reject duplicate keys and null values as well as
	// unknown fields. Only a single JSON object is accepted.
	token, err := decoder.Token()
	if err != nil || token != json.Delim('{') {
		return errors.New("config must be a JSON object")
	}
	seen := make(map[string]bool)
	for decoder.More() {
		token, err = decoder.Token()
		if err != nil {
			return errors.New("invalid config JSON")
		}
		key, ok := token.(string)
		if !ok {
			return errors.New("invalid config field")
		}
		if seen[key] {
			return errors.New("duplicate config field")
		}
		seen[key] = true
		var raw json.RawMessage
		if err := decoder.Decode(&raw); err != nil {
			return errors.New("invalid config JSON")
		}
		if err := assign(key, raw); err != nil {
			return err
		}
	}
	if _, err := decoder.Token(); err != nil {
		return errors.New("invalid config JSON")
	}
	var extra any
	if err := decoder.Decode(&extra); err != io.EOF {
		return errors.New("config must contain exactly one JSON object")
	}
	return nil
}

func (c Config) Validate() error {
	if n := c.ResourceLogIntervalSeconds; n != 0 && (n < 5 || n > 3600) {
		return errors.New("resourceLogIntervalSeconds must be 0 or between 5 and 3600")
	}
	if c.Execution != nil {
		if err := c.Execution.Validate(); err != nil {
			return err
		}
		if c.Execution.Enabled && (c.MQTT == nil || !c.MQTT.Enabled || c.MQTT.Profile != "backend") {
			return errors.New("execution requires MQTT backend profile")
		}
	}
	switch c.LogLevel {
	case "debug", "info", "warn", "error":
	default:
		return errors.New("logLevel must be debug, info, warn or error")
	}
	switch c.LogFormat {
	case "json", "text":
	default:
		return errors.New("logFormat must be json or text")
	}
	if c.MQTT != nil {
		if err := c.MQTT.Validate(); err != nil {
			return err
		}
	}
	if c.Presence != nil {
		if err := c.Presence.Validate(); err != nil {
			return err
		}
		if c.Presence.Enabled && c.MQTT != nil && c.MQTT.Enabled && c.Presence.NodeID != c.MQTT.NodeID {
			return errors.New("presence.nodeId must match mqtt.nodeId")
		}
	}
	return nil
}
