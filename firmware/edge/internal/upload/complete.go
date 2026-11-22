package upload

import (
	"context"
	"log/slog"
	"netguard/edge/internal/commands"
	"netguard/edge/internal/vectors"
	"os"
)

// Complete runs after measurement, under the live agent context. The server
// links PCAP records to telemetry by executionId; no pcapEvidence metric is added
// because main treats that metric as a standalone PCAP vector.
func (c *Client) Complete(logger *slog.Logger) func(context.Context, commands.Command, vectors.Result) vectors.Result {
	return func(ctx context.Context, cmd commands.Command, r vectors.Result) vectors.Result {
		if r.LocalCapture == nil {
			return r
		}
		a := r.LocalCapture
		r.LocalCapture = nil
		delivery, cancel := context.WithTimeout(ctx, DeliveryTimeout)
		defer cancel()
		receipt, hash, err := c.Send(delivery, File{Path: a.Path, Size: a.Size, NodeID: r.NodeID, ExecutionID: r.ExecutionID})
		if err != nil {
			if logger != nil {
				logger.Warn("evidence_pending", "node_id", r.NodeID, "execution_id", r.ExecutionID, "sha256", hash, "code", err.Error(), "vector_error", r.Error)
			}
			r.Status = "ERROR"
			r.ObservedResult = ""
			r.Error = err.Error()
			return r
		}
		if logger != nil {
			logger.Info("evidence_confirmed", "node_id", r.NodeID, "execution_id", r.ExecutionID, "evidence_id", receipt.ID, "sha256", hash, "bytes", receipt.Size)
		}
		if err := os.Remove(a.Path); err != nil && logger != nil {
			logger.Warn("evidence_cleanup_failed", "execution_id", r.ExecutionID, "code", "LOCAL_CLEANUP_FAILED")
		}
		return r
	}
}
