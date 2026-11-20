package config

import (
	"encoding/json"
	"errors"
	"net/url"
	"strings"
	"unicode/utf8"
)

type PresenceConfig struct {
	Enabled        bool   `json:"enabled"`
	NodeID         string `json:"nodeId"`
	IdentityFile   string `json:"identityFile"`
	InterfaceName  string `json:"interfaceName"`
	LogicalSegment string `json:"logicalSegment"`
	RegisterURL    string `json:"registerURL"`
}

func parsePresence(raw json.RawMessage) (PresenceConfig, error) {
	var cfg PresenceConfig
	err := object(raw, func(key string, value json.RawMessage) error {
		if key == "enabled" {
			var typed any
			if json.Unmarshal(value, &typed) != nil {
				return errors.New("presence.enabled must be a boolean")
			}
			var ok bool
			cfg.Enabled, ok = typed.(bool)
			if !ok {
				return errors.New("presence.enabled must be a boolean")
			}
			return nil
		}
		fields := map[string]*string{"nodeId": &cfg.NodeID, "identityFile": &cfg.IdentityFile,
			"interfaceName": &cfg.InterfaceName, "logicalSegment": &cfg.LogicalSegment, "registerURL": &cfg.RegisterURL}
		field, ok := fields[key]
		if !ok {
			return errors.New("unknown presence config field")
		}
		text, err := stringValue(value)
		if err != nil {
			return errors.New("presence fields must be strings except enabled")
		}
		*field = text
		return nil
	})
	return cfg, err
}

func (c PresenceConfig) Validate() error {
	if !c.Enabled {
		return nil
	}
	if !nodePattern.MatchString(c.NodeID) {
		return errors.New("invalid presence.nodeId")
	}
	if c.IdentityFile == "" || strings.ContainsAny(c.IdentityFile, "\x00\r\n") {
		return errors.New("presence.identityFile is required")
	}
	if strings.TrimSpace(c.InterfaceName) == "" || strings.ContainsAny(c.InterfaceName, "\x00\r\n") {
		return errors.New("presence.interfaceName is required")
	}
	if c.LogicalSegment == "" || c.LogicalSegment != strings.TrimSpace(c.LogicalSegment) || utf8.RuneCountInString(c.LogicalSegment) > 100 || strings.ContainsAny(c.LogicalSegment, "\x00\r\n\t") {
		return errors.New("invalid presence.logicalSegment")
	}
	switch strings.ToUpper(c.LogicalSegment) {
	case "WAN", "INTERNET", "PUBLIC", "EXTERNAL":
		return errors.New("presence.logicalSegment is not authorized")
	}
	u, err := url.Parse(c.RegisterURL)
	if err != nil || u == nil || (u.Scheme != "http" && u.Scheme != "https") || u.Hostname() == "" || u.User != nil || u.Path != "/api/v1/nodes/register" || u.RawQuery != "" || u.Fragment != "" || u.Opaque != "" {
		return errors.New("presence.registerURL must be an HTTP(S) nodes/register endpoint without credentials, query or fragment")
	}
	return nil
}
