package config

import (
	"encoding/json"
	"errors"
)

// ExecutionConfig is opt-in. PolicyFile is a reviewed snapshot of Backend's
// approved inventory; receiving a command never adds a target to this policy.
type ExecutionConfig struct {
	Enabled       bool           `json:"enabled"`
	PolicyFile    string         `json:"policyFile"`
	CAFile        string         `json:"caFile,omitempty"`
	QueueCapacity int            `json:"queueCapacity"`
	Capture       *CaptureConfig `json:"capture,omitempty"`
	Upload        *UploadConfig  `json:"upload,omitempty"`
	Outbox        *OutboxConfig  `json:"outbox,omitempty"`
}

func parseExecution(raw json.RawMessage) (ExecutionConfig, error) {
	c := ExecutionConfig{QueueCapacity: 8}
	err := object(raw, func(key string, value json.RawMessage) error {
		switch key {
		case "outbox":
			outbox, err := parseOutbox(value)
			if err != nil {
				return err
			}
			c.Outbox = &outbox
			return nil
		case "upload":
			upload, err := parseUpload(value)
			if err != nil {
				return err
			}
			c.Upload = &upload
			return nil
		case "capture":
			capture, err := parseCapture(value)
			if err != nil {
				return err
			}
			c.Capture = &capture
			return nil
		case "enabled":
			if string(value) != "true" && string(value) != "false" {
				return errors.New("execution.enabled must be boolean")
			}
			return json.Unmarshal(value, &c.Enabled)
		case "policyFile", "caFile":
			s, err := stringValue(value)
			if err != nil {
				return errors.New("execution paths must be strings")
			}
			if key == "policyFile" {
				c.PolicyFile = s
			} else {
				c.CAFile = s
			}
			return nil
		case "queueCapacity":
			if string(value) == "null" {
				return errors.New("invalid execution.queueCapacity")
			}
			return json.Unmarshal(value, &c.QueueCapacity)
		default:
			return errors.New("unknown execution config field")
		}
	})
	return c, err
}

func (c ExecutionConfig) Validate() error {
	if c.Outbox != nil {
		if err := c.Outbox.Validate(); err != nil {
			return err
		}
		if c.Outbox.Enabled && !c.Enabled {
			return errors.New("outbox requires enabled execution")
		}
		if c.Outbox.Enabled && c.Upload != nil && c.Upload.Enabled && c.Outbox.MaxBytes < 8*1024*1024 {
			return errors.New("outbox requires eight MiB reserve for evidence")
		}
	}
	if c.Upload != nil {
		if err := c.Upload.Validate(); err != nil {
			return err
		}
		if c.Upload.Enabled && (!c.Enabled || c.Capture == nil || !c.Capture.Enabled) {
			return errors.New("upload requires enabled execution and capture")
		}
	}
	if c.Capture != nil {
		if err := c.Capture.Validate(); err != nil {
			return err
		}
		if c.Capture.Enabled && !c.Enabled {
			return errors.New("capture requires enabled execution")
		}
	}
	if !c.Enabled {
		return nil
	}
	if c.PolicyFile == "" {
		return errors.New("execution.policyFile is required")
	}
	if c.QueueCapacity < 1 || c.QueueCapacity > 64 {
		return errors.New("execution.queueCapacity must be 1..64")
	}
	return nil
}
