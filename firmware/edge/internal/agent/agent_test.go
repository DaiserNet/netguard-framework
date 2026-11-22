package agent

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"testing"

	"netguard/edge/internal/config"
	"netguard/edge/internal/mqtt"
)

type fakeTransport struct {
	failed               chan struct{}
	failure              error
	closed               bool
	closeContextCanceled bool
	publishes            int
	topic                string
	payload              []byte
}

func (f *fakeTransport) AwaitReady(context.Context) error { return f.failure }
func (f *fakeTransport) Publish(_ context.Context, topic string, payload []byte) error {
	f.publishes++
	f.topic = topic
	f.payload = payload
	return f.failure
}
func (f *fakeTransport) Messages() <-chan mqtt.Message { return nil }
func (f *fakeTransport) Failure() <-chan struct{}      { return f.failed }
func (f *fakeTransport) Err() error                    { return f.failure }
func (f *fakeTransport) Close(ctx context.Context) error {
	f.closed = true
	f.closeContextCanceled = ctx.Err() != nil
	return nil
}

func TestProbeIsSingleOpaqueLitePublication(t *testing.T) {
	fake := &fakeTransport{}
	cfg := config.MQTTConfig{Profile: "lite", NodeID: "NG-EDGE-DEV"}
	if err := runTransport(context.Background(), slog.New(slog.NewTextHandler(io.Discard, nil)), fake, cfg, true, nil); err != nil {
		t.Fatal(err)
	}
	var payload map[string]string
	if err := json.Unmarshal(fake.payload, &payload); err != nil {
		t.Fatal(err)
	}
	if !fake.closed || fake.publishes != 1 || fake.topic != "netguard/v1/nodes/NG-EDGE-DEV/results" || payload["kind"] != "ng-edge-transport-probe" || len(payload["probeId"]) != 24 {
		t.Fatal("invalid probe transport behavior")
	}
}

func TestTransportCleanupOnCancelAndFailure(t *testing.T) {
	for _, failure := range []bool{false, true} {
		ctx, cancel := context.WithCancel(context.Background())
		fake := &fakeTransport{failed: make(chan struct{})}
		if failure {
			fake.failure = errors.New("TRANSPORT_TEST_FAILURE")
			close(fake.failed)
		} else {
			cancel()
		}
		err := runTransport(ctx, slog.New(slog.NewTextHandler(io.Discard, nil)), fake, config.MQTTConfig{}, false, nil)
		cancel()
		if (err != nil) != failure || !fake.closed || fake.closeContextCanceled || fake.publishes != 0 {
			t.Fatal("transport not closed correctly")
		}
	}
}
