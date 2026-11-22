package presence

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"time"

	"netguard/edge/internal/config"
	"netguard/edge/internal/version"
)

const HeartbeatInterval = 4 * time.Second

// These fields are confirmed by Backend DTO and heartbeat.schema.json. Optional
// wall-clock timestamp is omitted; uptime is measured with Go's monotonic clock.
type Heartbeat struct {
	NodeID          string `json:"nodeId"`
	Status          string `json:"status"`
	FirmwareVersion string `json:"firmwareVersion"`
	UptimeMS        int64  `json:"uptimeMs"`
}

type Publisher interface {
	AwaitReady(context.Context) error
	Publish(context.Context, string, []byte) error
}

type Runner struct {
	Registrar *Registrar
	Publisher Publisher
	Logger    *slog.Logger
	Config    config.PresenceConfig
	Info      version.Info
	Topic     string
	StartedAt time.Time
	Interval  time.Duration
	Wait      func(context.Context, time.Duration) error
	Busy      func() bool
}

func (r *Runner) Run(ctx context.Context) error {
	registered, err := r.Registrar.Register(ctx, r.Config, r.Info)
	if err != nil {
		return err
	}
	interval := r.Interval
	if interval == 0 {
		interval = HeartbeatInterval
	}
	wait := r.Wait
	if wait == nil {
		wait = Wait
	}
	if r.StartedAt.IsZero() {
		r.StartedAt = time.Now()
	}
	for {
		if err := r.Publisher.AwaitReady(ctx); err != nil {
			return err
		}
		if err := ctx.Err(); err != nil {
			return err
		}
		// Resample the configured interface after MQTT recovery and on every
		// heartbeat. Registrar retains the same identity and retry policy.
		ip, ipErr := r.Registrar.IP(ctx)
		if ipErr != nil || ip != registered.IP {
			registered, err = r.Registrar.Register(ctx, r.Config, r.Info)
			if err != nil {
				return err
			}
		}
		uptime := time.Since(r.StartedAt).Milliseconds()
		if uptime < 0 {
			uptime = 0
		}
		status := "ACTIVE"
		if r.Busy != nil && r.Busy() {
			status = "EXECUTING"
		}
		payload, _ := json.Marshal(Heartbeat{r.Config.NodeID, status, r.Info.Version, uptime})
		if err := r.Publisher.Publish(ctx, r.Topic, payload); err != nil {
			if ctx.Err() != nil {
				return ctx.Err()
			}
			r.Logger.Warn("heartbeat_unconfirmed", "node_id", r.Config.NodeID)
		} else {
			r.Logger.Info("heartbeat_sent", "node_id", r.Config.NodeID, "status", status, "uptime_ms", uptime, "qos", 1)
		}
		if err := wait(ctx, interval); err != nil {
			return err
		}
	}
}

func NormalCancellation(ctx context.Context, err error) error {
	if ctx.Err() != nil && (errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded)) {
		return nil
	}
	return err
}
