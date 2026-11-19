// Package config loads the local, network-independent EDGE-01 configuration.
package config

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
)

const MaxFileBytes = 8192

type Config struct {
	LogLevel  string `json:"logLevel"`
	LogFormat string `json:"logFormat"`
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
	return parse(data)
}

func parse(data []byte) (Config, error) {
	cfg := Defaults()
	decoder := json.NewDecoder(bytes.NewReader(data))
	// Read fields explicitly to reject duplicate keys and null values as well as
	// unknown fields. Only a single JSON object is accepted.
	token, err := decoder.Token()
	if err != nil || token != json.Delim('{') {
		return Config{}, errors.New("config must be a JSON object")
	}
	seen := make(map[string]bool)
	for decoder.More() {
		token, err = decoder.Token()
		if err != nil {
			return Config{}, errors.New("invalid config JSON")
		}
		key, ok := token.(string)
		if !ok || (key != "logLevel" && key != "logFormat") {
			return Config{}, errors.New("unknown config field; allowed: logLevel, logFormat")
		}
		if seen[key] {
			return Config{}, fmt.Errorf("duplicate config field: %s", key)
		}
		seen[key] = true
		var value any
		if err := decoder.Decode(&value); err != nil {
			return Config{}, errors.New("invalid config JSON")
		}
		text, ok := value.(string)
		if !ok {
			return Config{}, fmt.Errorf("%s must be a string", key)
		}
		switch key {
		case "logLevel":
			cfg.LogLevel = text
		case "logFormat":
			cfg.LogFormat = text
		}
	}
	if _, err := decoder.Token(); err != nil {
		return Config{}, errors.New("invalid config JSON")
	}
	var extra any
	if err := decoder.Decode(&extra); err != io.EOF {
		return Config{}, errors.New("config must contain exactly one JSON object")
	}
	if err := cfg.Validate(); err != nil {
		return Config{}, err
	}
	return cfg, nil
}

func (c Config) Validate() error {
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
	return nil
}
