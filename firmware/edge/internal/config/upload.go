package config

import (
	"encoding/json"
	"errors"
	"net/url"
	"strings"
)

type UploadConfig struct {
	Enabled   bool   `json:"enabled"`
	URL       string `json:"url"`
	TokenFile string `json:"tokenFile"`
	CAFile    string `json:"caFile,omitempty"`
}

func parseUpload(raw json.RawMessage) (UploadConfig, error) {
	var c UploadConfig
	err := object(raw, func(key string, value json.RawMessage) error {
		if key == "enabled" {
			if string(value) != "true" && string(value) != "false" {
				return errors.New("upload.enabled must be boolean")
			}
			return json.Unmarshal(value, &c.Enabled)
		}
		fields := map[string]*string{"url": &c.URL, "tokenFile": &c.TokenFile, "caFile": &c.CAFile}
		p, ok := fields[key]
		if !ok {
			return errors.New("unknown upload config field")
		}
		s, err := stringValue(value)
		if err != nil {
			return errors.New("upload paths and URL must be strings")
		}
		*p = s
		return nil
	})
	return c, err
}

func (c UploadConfig) Validate() error {
	if !c.Enabled {
		return nil
	}
	u, err := url.Parse(c.URL)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.Path != "/api/v1/evidence/pcap" || u.RawQuery != "" || u.Fragment != "" {
		return errors.New("upload.url requires HTTPS /api/v1/evidence/pcap")
	}
	if c.TokenFile == "" {
		return errors.New("upload.tokenFile is required")
	}
	for _, p := range []string{c.TokenFile, c.CAFile} {
		if strings.ContainsAny(p, "\x00\r\n") {
			return errors.New("invalid upload path")
		}
	}
	return nil
}
