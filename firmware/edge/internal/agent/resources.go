package agent

import (
	"context"
	"log/slog"
	"runtime/metrics"
	"time"
)

func startResourceLogging(parent context.Context, logger *slog.Logger, interval time.Duration) func() {
	ctx, cancel := context.WithCancel(parent)
	done := make(chan struct{})
	go func() {
		defer close(done)
		ticker := time.NewTicker(interval)
		defer ticker.Stop()
		samples := []metrics.Sample{
			{Name: "/sched/goroutines:goroutines"},
			{Name: "/memory/classes/heap/objects:bytes"},
			{Name: "/memory/classes/heap/stacks:bytes"},
			{Name: "/gc/cycles/total:gc-cycles"},
		}
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				if ctx.Err() != nil {
					return
				}
				metrics.Read(samples)
				logger.Info("runtime_resources", "goroutines", samples[0].Value.Uint64(),
					"heap_objects_bytes", samples[1].Value.Uint64(), "heap_stacks_bytes", samples[2].Value.Uint64(),
					"gc_cycles", samples[3].Value.Uint64())
			}
		}
	}()
	return func() {
		cancel()
		<-done
	}
}
