package capture

import (
	"context"
	"log/slog"
	"time"

	"netguard/edge/internal/commands"
	"netguard/edge/internal/vectors"
)

// Runner wraps an authorized vector with local PCAP capture. Telemetry remains
// the existing vector's observation; capture is not a delivered evidence claim.
type Runner struct {
	Manager *Manager
	Policy  commands.Policy
	NodeID  string
	Vector  func(context.Context, commands.Command) vectors.Result
	Logger  *slog.Logger
}

func (r *Runner) Execute(parent context.Context, c commands.Command) vectors.Result {
	failure := func(code string) vectors.Result {
		return vectors.Result{ExecutionID: c.ExecutionID, NodeID: c.NodeID, TargetID: c.TargetID,
			Timestamp: time.Now().UTC().Format(time.RFC3339Nano), Status: "ERROR", Error: code, Metrics: map[string]any{}}
	}
	if err := r.Policy.Validate(c, r.NodeID, time.Now()); err != nil {
		return failure(err.Error())
	}
	ctx, cancel := context.WithTimeout(parent, time.Duration(c.Parameters.TimeoutMS)*time.Millisecond)
	defer cancel()
	session, err := r.Manager.Start(ctx, c)
	if err != nil {
		return failure(err.Error())
	}
	// Always reap the helper, including a panic in a supplied vector.
	defer session.Stop()
	if ctx.Err() != nil {
		return failure("CAPTURE_CONTEXT_CANCELED")
	}
	result := r.Vector(ctx, c)
	artifact, err := session.Stop()
	if err != nil {
		return failure(err.Error())
	}
	if r.Logger != nil {
		r.Logger.Info("capture_stored", "node_id", artifact.NodeID, "execution_id", artifact.ExecutionID,
			"bytes", artifact.Size, "packets", artifact.Packets, "stop_reason", artifact.StopReason)
	}
	result.LocalCapture = &vectors.LocalCapture{Path: artifact.Path, Size: artifact.Size}
	return result
}
