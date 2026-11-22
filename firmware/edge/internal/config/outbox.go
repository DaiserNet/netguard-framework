package config

import (
	"encoding/json"
	"errors"
	"strings"
)

type OutboxConfig struct {
	Enabled    bool   `json:"enabled"`
	Directory  string `json:"directory"`
	MaxBytes   int64  `json:"maxBytes"`
	MaxEntries int    `json:"maxEntries"`
	MaxPending int    `json:"maxPending"`
}

func parseOutbox(raw json.RawMessage) (OutboxConfig, error) {
	c := OutboxConfig{MaxBytes: 64 * 1024 * 1024, MaxEntries: 2048, MaxPending: 64}
	err := object(raw, func(key string, value json.RawMessage) error {
		if string(value) == "null" {
			return errors.New("outbox fields cannot be null")
		}
		switch key {
		case "enabled":
			if string(value) != "true" && string(value) != "false" {
				return errors.New("outbox.enabled must be boolean")
			}
			return json.Unmarshal(value, &c.Enabled)
		case "directory":
			s, e := stringValue(value)
			if e != nil {
				return errors.New("outbox.directory must be a string")
			}
			c.Directory = s
			return nil
		case "maxBytes":
			return json.Unmarshal(value, &c.MaxBytes)
		case "maxEntries":
			return json.Unmarshal(value, &c.MaxEntries)
		case "maxPending":
			return json.Unmarshal(value, &c.MaxPending)
		default:
			return errors.New("unknown outbox config field")
		}
	})
	return c, err
}

func (c OutboxConfig) Validate() error {
	if !c.Enabled {
		return nil
	}
	if c.Directory == "" || strings.ContainsAny(c.Directory, "\x00\r\n") {
		return errors.New("outbox.directory is required")
	}
	if c.MaxBytes < 128*1024 || c.MaxBytes > 1024*1024*1024 || c.MaxEntries < 1 || c.MaxEntries > 8192 || c.MaxPending < 1 || c.MaxPending > c.MaxEntries {
		return errors.New("invalid outbox storage limits")
	}
	return nil
}
