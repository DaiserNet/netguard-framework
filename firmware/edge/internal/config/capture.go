package config

import (
	"encoding/json"
	"errors"
	"path/filepath"
	"strings"
)

// CaptureConfig enables local evidence collection for the existing vectors.
// Delivery credentials and HTTPS settings belong to EDGE-10.
type CaptureConfig struct {
	Enabled       bool   `json:"enabled"`
	Directory     string `json:"directory"`
	InterfaceName string `json:"interfaceName"`
	HelperPath    string `json:"helperPath"`
}

func parseCapture(raw json.RawMessage) (CaptureConfig, error) {
	var c CaptureConfig
	err := object(raw, func(key string, value json.RawMessage) error {
		if key == "enabled" {
			if string(value) != "true" && string(value) != "false" {
				return errors.New("capture.enabled must be boolean")
			}
			return json.Unmarshal(value, &c.Enabled)
		}
		fields := map[string]*string{"directory": &c.Directory, "interfaceName": &c.InterfaceName, "helperPath": &c.HelperPath}
		field, ok := fields[key]
		if !ok {
			return errors.New("unknown capture config field")
		}
		s, err := stringValue(value)
		if err != nil {
			return errors.New("capture paths and interface must be strings")
		}
		*field = s
		return nil
	})
	return c, err
}

func (c CaptureConfig) Validate() error {
	if !c.Enabled {
		return nil
	}
	if c.Directory == "" || !filepath.IsAbs(c.HelperPath) {
		return errors.New("capture requires directory and absolute helperPath")
	}
	for _, path := range []string{c.Directory, c.HelperPath} {
		if strings.ContainsAny(path, "\x00\r\n") {
			return errors.New("invalid capture path")
		}
	}
	i := c.InterfaceName
	if i == "" || i == "any" || len(i) > 64 || strings.HasPrefix(i, "-") || strings.ContainsAny(i, "\x00\r\n\t /\\") {
		return errors.New("capture requires one authorized interface")
	}
	return nil
}
