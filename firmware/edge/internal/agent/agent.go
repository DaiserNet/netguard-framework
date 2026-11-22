// Package agent connects presence, MQTT transport and the opt-in vector executor.
package agent

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"netguard/edge/internal/capture"
	"netguard/edge/internal/commands"
	"netguard/edge/internal/config"
	"netguard/edge/internal/delivery"
	"netguard/edge/internal/executor"
	"netguard/edge/internal/mqtt"
	"netguard/edge/internal/presence"
	"netguard/edge/internal/upload"
	"netguard/edge/internal/vectors"
	"netguard/edge/internal/version"
)

// Transport is the boundary for presence, execution events and test doubles.
type Transport interface {
	AwaitReady(context.Context) error
	Publish(context.Context, string, []byte) error
	Messages() <-chan mqtt.Message
	Failure() <-chan struct{}
	Err() error
	Close(context.Context) error
}

type Options struct {
	MQTT                *config.MQTTConfig
	Presence            *config.PresenceConfig
	Execution           *config.ExecutionConfig
	Probe               bool
	RegisterOnly        bool
	ResourceLogInterval time.Duration
}

func Run(ctx context.Context, logger *slog.Logger, info version.Info, options Options) (runErr error) {
	cfg, probe := options.MQTT, options.Probe
	enabled := cfg != nil && cfg.Enabled
	logger.Info("agent_started", "version", info.Version, "commit", info.Commit,
		"go", info.GoVersion, "os", info.OS, "arch", info.Arch,
		"scope", "EDGE-14", "networking_enabled", enabled || (options.Presence != nil && options.Presence.Enabled))
	defer func() {
		reason := "completed"
		if ctx.Err() != nil {
			reason = ctx.Err().Error()
		}
		if runErr != nil {
			reason = runErr.Error()
		}
		logger.Info("agent_stopped", "reason", reason)
	}()
	if options.ResourceLogInterval > 0 && !options.RegisterOnly && !probe {
		stop := startResourceLogging(ctx, logger, options.ResourceLogInterval)
		defer stop()
	}
	var runner *presence.Runner
	var policy commands.Policy
	var vectorRunner *vectors.Runner
	var captureManager *capture.Manager
	var uploader *upload.Client
	var outbox *delivery.Store
	executionEnabled := options.Execution != nil && options.Execution.Enabled
	if executionEnabled {
		if !enabled || cfg.Profile != "backend" {
			return errors.New("EXECUTION_REQUIRES_BACKEND_MQTT")
		}
		var err error
		policy, err = commands.LoadPolicy(options.Execution.PolicyFile)
		if err != nil {
			return err
		}
		vectorRunner, err = vectors.New(options.Execution.CAFile)
		if err != nil {
			return err
		}
		if cc := options.Execution.Capture; cc != nil && cc.Enabled {
			captureManager, err = capture.New(cc.Directory, cc.HelperPath, cc.InterfaceName)
			if err != nil {
				return err
			}
		}
		if uc := options.Execution.Upload; uc != nil && uc.Enabled {
			uploader, err = upload.New(uc.URL, uc.TokenFile, uc.CAFile)
			if err != nil {
				return err
			}
			defer uploader.Close()
		}
		if oc := options.Execution.Outbox; oc != nil && oc.Enabled && !options.RegisterOnly {
			captureDirectory := ""
			if captureManager != nil {
				captureDirectory = captureManager.Directory
			}
			outbox, err = delivery.Open(delivery.Options{Directory: oc.Directory, NodeID: cfg.NodeID, MaxBytes: oc.MaxBytes, MaxEntries: oc.MaxEntries, MaxPending: oc.MaxPending, Evidence: uploader != nil, CaptureDirectory: captureDirectory})
			if err != nil {
				return err
			}
			defer func() {
				if err := outbox.Close(); err != nil && runErr == nil {
					runErr = err
				}
			}()
			stats := outbox.Stats()
			logger.Info("outbox_opened", "entries", stats.Entries, "pending", stats.Pending, "blocked", stats.Blocked, "bytes", stats.Bytes)
		}
	}
	if options.Presence != nil && options.Presence.Enabled {
		p := *options.Presence
		id, created, err := presence.EnsureIdentity(p.IdentityFile, p.NodeID)
		if err != nil {
			return err
		}
		logger.Info("identity_ready", "node_id", id, "created", created)
		registrar := presence.NewRegistrar(func(ctx context.Context) (string, error) { return presence.InterfaceIPv4(ctx, p.InterfaceName) }, logger)
		if executionEnabled {
			registrar.Capabilities = commands.Capabilities()
		}
		defer registrar.Close()
		if options.RegisterOnly {
			_, err := registrar.Register(ctx, p, info)
			if err != nil && ctx.Err() != nil {
				return errors.New("REGISTRATION_NOT_CONFIRMED")
			}
			return err
		}
		if !enabled {
			return errors.New("PRESENCE_REQUIRES_MQTT")
		}
		runner = &presence.Runner{Registrar: registrar, Logger: logger, Config: p, Info: info, Topic: mqtt.NodeTopics(*cfg).Heartbeat, StartedAt: time.Now()}
	}
	if !enabled {
		<-ctx.Done()
		return nil
	}
	client, err := mqtt.New(ctx, *cfg, logger)
	if err != nil {
		return err
	}
	if runner != nil {
		runner.Publisher = client
	}
	var worker *executor.Executor
	var deliveryWorker *delivery.Worker
	if executionEnabled {
		execute := vectorRunner.Execute
		if captureManager != nil {
			runner := &capture.Runner{Manager: captureManager, Policy: policy, NodeID: cfg.NodeID, Vector: execute, Logger: logger}
			execute = runner.Execute
		}
		var publisher executor.Publisher = client
		if outbox != nil {
			publisher = outbox
		}
		worker = executor.New(cfg.NodeID, policy, options.Execution.QueueCapacity, publisher, execute, logger)
		if runner != nil {
			runner.Busy = worker.Busy
		}
		if outbox != nil {
			worker.Durable = outbox
			deliveryWorker = &delivery.Worker{Store: outbox, Publisher: durablePublisher{client}, Logger: logger}
			if uploader != nil {
				deliveryWorker.Uploader = uploader
			}
		} else if uploader != nil {
			worker.Complete = uploader.Complete(logger)
		}
	}
	return runManagedTransport(ctx, logger, client, *cfg, probe, runner, worker, deliveryWorker)
}

type durablePublisher struct{ client *mqtt.Client }

func (p durablePublisher) Publish(ctx context.Context, topic string, data []byte) error {
	return p.client.PublishDurable(ctx, topic, data)
}

func runTransport(ctx context.Context, logger *slog.Logger, transport Transport, cfg config.MQTTConfig, probe bool, runner *presence.Runner, workers ...*executor.Executor) (runErr error) {
	var worker *executor.Executor
	if len(workers) > 0 {
		worker = workers[0]
	}
	return runManagedTransport(ctx, logger, transport, cfg, probe, runner, worker, nil)
}

func runManagedTransport(ctx context.Context, logger *slog.Logger, transport Transport, cfg config.MQTTConfig, probe bool, runner *presence.Runner, worker *executor.Executor, outbox *delivery.Worker) (runErr error) {
	runCtx, cancelRun := context.WithCancel(ctx)
	var workerDone chan struct{}
	var workerErrors <-chan error
	if worker != nil {
		workerDone = make(chan struct{})
		workerErrors = worker.Failures()
		go func() { defer close(workerDone); worker.Run(runCtx) }()
	}
	var deliveryDone chan struct{}
	var deliveryErrors chan error
	if outbox != nil {
		deliveryDone = make(chan struct{})
		deliveryErrors = make(chan error, 1)
		go func() {
			defer close(deliveryDone)
			if err := outbox.Run(runCtx); err != nil {
				deliveryErrors <- err
			}
		}()
	}
	var rejections <-chan mqtt.Message
	if source, ok := transport.(interface{ Rejections() <-chan mqtt.Message }); ok {
		rejections = source.Rejections()
	}
	var presenceDone chan struct{}
	var presenceErr error
	if runner != nil {
		presenceDone = make(chan struct{})
		go func() { presenceErr = runner.Run(runCtx); close(presenceDone) }()
	}
	defer func() {
		stop, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		cancelRun()
		if workerDone != nil {
			select {
			case <-workerDone:
				select {
				case err := <-workerErrors:
					if runErr == nil {
						runErr = err
					}
				default:
				}
			case <-stop.Done():
				if runErr == nil {
					runErr = errors.New("EXECUTOR_SHUTDOWN_TIMEOUT")
				}
			}
		}
		if presenceDone != nil {
			select {
			case <-presenceDone:
			case <-stop.Done():
				if runErr == nil {
					runErr = errors.New("PRESENCE_SHUTDOWN_TIMEOUT")
				}
			}
		}
		if deliveryDone != nil {
			select {
			case <-deliveryDone:
			case <-stop.Done():
				if runErr == nil {
					runErr = errors.New("OUTBOX_SHUTDOWN_TIMEOUT")
				}
			}
		}
		if err := transport.Close(stop); err != nil && runErr == nil {
			runErr = err
		}
	}()
	if probe {
		if cfg.Profile != "lite" {
			return errors.New("MQTT_PROBE_REQUIRES_LITE_PROFILE")
		}
		op, cancel := context.WithTimeout(ctx, 15*time.Second)
		defer cancel()
		if err := transport.AwaitReady(op); err != nil {
			if transport.Err() != nil {
				return transport.Err()
			}
			return errors.New("MQTT_PROBE_NOT_READY")
		}
		id := make([]byte, 12)
		if _, err := rand.Read(id); err != nil {
			return errors.New("MQTT_PROBE_RANDOM_FAILED")
		}
		probeID := hex.EncodeToString(id)
		payload, _ := json.Marshal(struct {
			Kind    string `json:"kind"`
			ProbeID string `json:"probeId"`
		}{"ng-edge-transport-probe", probeID})
		if err := transport.Publish(op, mqtt.NodeTopics(cfg).ProbeResult, payload); err != nil {
			return err
		}
		logger.Info("mqtt_probe_complete", "probe_id", probeID)
		return nil
	}
	for {
		select {
		case <-ctx.Done():
			return nil
		case <-transport.Failure():
			return transport.Err()
		case <-presenceDone:
			return presence.NormalCancellation(ctx, presenceErr)
		case err := <-workerErrors:
			return err
		case err := <-deliveryErrors:
			return err
		case message := <-transport.Messages():
			if worker != nil {
				_ = worker.Submit(runCtx, message.Payload)
				continue
			}
			logger.Info("mqtt_message_received", "topic", message.Topic, "bytes", len(message.Payload),
				"payload_sha256", fmt.Sprintf("%x", sha256.Sum256(message.Payload)), "executed", false)
		case message := <-rejections:
			if worker != nil {
				worker.Reject(runCtx, message.Payload, "COMMAND_RECEIVE_BUFFER_FULL")
			}
		}
	}
}
