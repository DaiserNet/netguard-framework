package config

import (
	"encoding/json"
	"errors"
	"net/url"
	"regexp"
	"strconv"
	"strings"
)

type MQTTConfig struct {
	Enabled        bool   `json:"enabled"`
	Profile        string `json:"profile"`
	BrokerURL      string `json:"brokerURL"`
	NodeID         string `json:"nodeId"`
	ClientID       string `json:"clientId"`
	Username       string `json:"username"`
	PasswordFile   string `json:"passwordFile"`
	CAFile         string `json:"caFile"`
	ClientCertFile string `json:"clientCertFile"`
	ClientKeyFile  string `json:"clientKeyFile"`
}

func parseMQTT(raw json.RawMessage) (MQTTConfig, error) {
	var cfg MQTTConfig
	err := object(raw, func(key string, value json.RawMessage) error {
		if key == "enabled" {
			var typed any
			if json.Unmarshal(value, &typed) != nil {
				return errors.New("mqtt.enabled must be a boolean")
			}
			var ok bool
			cfg.Enabled, ok = typed.(bool)
			if !ok {
				return errors.New("mqtt.enabled must be a boolean")
			}
			return nil
		}
		fields := map[string]*string{"profile": &cfg.Profile, "brokerURL": &cfg.BrokerURL,
			"nodeId": &cfg.NodeID, "clientId": &cfg.ClientID, "username": &cfg.Username,
			"passwordFile": &cfg.PasswordFile, "caFile": &cfg.CAFile,
			"clientCertFile": &cfg.ClientCertFile, "clientKeyFile": &cfg.ClientKeyFile}
		field, ok := fields[key]
		if !ok {
			return errors.New("unknown mqtt config field")
		}
		text, err := stringValue(value)
		if err != nil {
			return errors.New("mqtt fields must be strings except enabled")
		}
		*field = text
		return nil
	})
	return cfg, err
}

var nodePattern = regexp.MustCompile(`^[A-Za-z0-9_-]{3,50}$`)
var clientPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{3,64}$`)

func (c MQTTConfig) Validate() error {
	if !c.Enabled {
		return nil
	}
	u, err := url.Parse(c.BrokerURL)
	if err != nil || u == nil || (u.Scheme != "tls" && u.Scheme != "mqtts") ||
		u.Hostname() == "" || u.User != nil || u.Path != "" || u.RawQuery != "" || u.Fragment != "" || u.Opaque != "" {
		return errors.New("mqtt.brokerURL must be tls://host:port or mqtts://host:port without credentials, path, query or fragment")
	}
	port, err := strconv.Atoi(u.Port())
	if err != nil || port < 1 || port > 65535 {
		return errors.New("mqtt.brokerURL requires an explicit valid port")
	}
	if !nodePattern.MatchString(c.NodeID) || !clientPattern.MatchString(c.ClientID) {
		return errors.New("invalid mqtt.nodeId or mqtt.clientId")
	}
	if !clientPattern.MatchString(c.Username) {
		return errors.New("invalid mqtt.username")
	}
	if c.PasswordFile == "" || c.CAFile == "" {
		return errors.New("mqtt.passwordFile and mqtt.caFile are required")
	}
	for _, path := range []string{c.PasswordFile, c.CAFile, c.ClientCertFile, c.ClientKeyFile} {
		if strings.ContainsAny(path, "\x00\r\n") {
			return errors.New("invalid mqtt file path")
		}
	}
	if (c.ClientCertFile == "") != (c.ClientKeyFile == "") {
		return errors.New("mqtt client certificate and key must be configured together")
	}
	switch c.Profile {
	case "lite":
		if c.NodeID != "NG-EDGE-DEV" || c.Username != "ng-edge-dev" {
			return errors.New("lite profile requires nodeId NG-EDGE-DEV and username ng-edge-dev")
		}
	case "backend":
		if c.Username != c.NodeID || c.ClientCertFile == "" {
			return errors.New("backend profile requires username equal to nodeId and a node mTLS certificate/key")
		}
	default:
		return errors.New("mqtt.profile must be lite or backend")
	}
	return nil
}
