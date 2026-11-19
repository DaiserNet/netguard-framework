// Package agent owns the minimal process lifecycle. Network components will be
// introduced only in their separately authorized stories.
package agent

import (
	"context"
	"log/slog"

	"netguard/edge/internal/version"
)

func Run(ctx context.Context, logger *slog.Logger, info version.Info) {
	logger.Info("agent_started", "version", info.Version, "commit", info.Commit,
		"go", info.GoVersion, "os", info.OS, "arch", info.Arch,
		"scope", "EDGE-01", "networking_enabled", false)
	// No busy loop, ticker, sockets or worker goroutines in EDGE-01.
	<-ctx.Done()
	logger.Info("agent_stopped", "reason", ctx.Err().Error())
}
