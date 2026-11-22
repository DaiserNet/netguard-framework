package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"os/signal"
	"syscall"
	"time"

	"netguard/edge/internal/agent"
	"netguard/edge/internal/capture"
	"netguard/edge/internal/commands"
	"netguard/edge/internal/config"
	"netguard/edge/internal/delivery"
	"netguard/edge/internal/logging"
	"netguard/edge/internal/mqtt"
	"netguard/edge/internal/presence"
	"netguard/edge/internal/upload"
	"netguard/edge/internal/vectors"
	"netguard/edge/internal/version"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	code := run(ctx, os.Args[1:], os.Stdout, os.Stderr)
	stop()
	os.Exit(code)
}

// run accepts its context and streams so CLI failures and cancellation can be
// tested without os.Exit or process-global signal handlers in unit tests.
func run(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	flags := flag.NewFlagSet("ng-edge", flag.ContinueOnError)
	flags.SetOutput(stderr)
	configPath := flags.String("config", "", "JSON config file (otherwise defaults)")
	showVersion := flags.Bool("version", false, "print version and exit")
	checkConfig := flags.Bool("check-config", false, "validate configuration and exit")
	runFor := flags.Duration("run-for", 0, "stop after a duration, e.g. 2s (0 waits for a signal)")
	probe := flags.Bool("mqtt-probe", false, "publish one diagnostic transport probe in the lite profile, then exit")
	initIdentity := flags.Bool("init-identity", false, "create or validate the provisioned persistent identity, then exit without network")
	registerOnly := flags.Bool("register-only", false, "register over HTTP with transient retries, then exit without MQTT or heartbeat")
	if err := flags.Parse(args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return 0
		}
		return 2
	}
	if flags.NArg() != 0 {
		fmt.Fprintln(stderr, "ng-edge: positional arguments are not supported")
		return 2
	}
	if *runFor < 0 {
		fmt.Fprintln(stderr, "ng-edge: run-for must be non-negative")
		return 2
	}
	if *showVersion {
		if _, err := fmt.Fprintln(stdout, version.Current().String()); err != nil {
			return 1
		}
		return 0
	}
	cfg, err := config.Load(*configPath)
	if err != nil {
		fmt.Fprintln(stderr, "ng-edge: configuration error:", err)
		return 2
	}
	if *probe && (cfg.MQTT == nil || !cfg.MQTT.Enabled || cfg.MQTT.Profile != "lite") {
		fmt.Fprintln(stderr, "ng-edge: mqtt-probe requires enabled MQTT with the lite profile")
		return 2
	}
	if (*initIdentity || *registerOnly) && (cfg.Presence == nil || !cfg.Presence.Enabled) {
		fmt.Fprintln(stderr, "ng-edge: enabled presence configuration is required")
		return 2
	}
	if (*initIdentity && *registerOnly) || (*probe && (cfg.Presence != nil && cfg.Presence.Enabled)) {
		fmt.Fprintln(stderr, "ng-edge: incompatible operation modes")
		return 2
	}
	if cfg.Presence != nil && cfg.Presence.Enabled && !*initIdentity && !*registerOnly && !*checkConfig && (cfg.MQTT == nil || !cfg.MQTT.Enabled) {
		fmt.Fprintln(stderr, "ng-edge: normal presence requires MQTT; use register-only for independent HTTP")
		return 2
	}
	if *checkConfig {
		if cfg.Execution != nil && cfg.Execution.Enabled {
			if oc := cfg.Execution.Outbox; oc != nil && oc.Enabled {
				if err := delivery.CheckDirectory(oc.Directory); err != nil {
					fmt.Fprintln(stderr, "ng-edge:", err)
					return 2
				}
			}
			if uc := cfg.Execution.Upload; uc != nil && uc.Enabled {
				client, err := upload.New(uc.URL, uc.TokenFile, uc.CAFile)
				if err != nil {
					fmt.Fprintln(stderr, "ng-edge:", err)
					return 2
				}
				client.Close()
			}
			if cc := cfg.Execution.Capture; cc != nil && cc.Enabled {
				if _, err := capture.New(cc.Directory, cc.HelperPath, cc.InterfaceName); err != nil {
					fmt.Fprintln(stderr, "ng-edge:", err)
					return 2
				}
			}
			if _, err := commands.LoadPolicy(cfg.Execution.PolicyFile); err != nil {
				fmt.Fprintln(stderr, "ng-edge:", err)
				return 2
			}
			if _, err := vectors.New(cfg.Execution.CAFile); err != nil {
				fmt.Fprintln(stderr, "ng-edge:", err)
				return 2
			}
		}
		if cfg.MQTT != nil && cfg.MQTT.Enabled {
			if err := mqtt.CheckFiles(*cfg.MQTT); err != nil {
				fmt.Fprintln(stderr, "ng-edge: configuration error:", err)
				return 2
			}
		}
		if _, err := fmt.Fprintln(stdout, "configuration OK"); err != nil {
			return 1
		}
		return 0
	}
	if *initIdentity {
		id, created, err := presence.EnsureIdentity(cfg.Presence.IdentityFile, cfg.Presence.NodeID)
		if err != nil {
			fmt.Fprintln(stderr, "ng-edge: identity error:", err)
			return 1
		}
		if _, err := fmt.Fprintf(stdout, "nodeId=%s created=%t\n", id, created); err != nil {
			return 1
		}
		return 0
	}
	logger, err := logging.New(stdout, cfg)
	if err != nil {
		fmt.Fprintln(stderr, "ng-edge: logger error:", err)
		return 2
	}
	if *runFor > 0 {
		var cancel context.CancelFunc
		ctx, cancel = context.WithTimeout(ctx, *runFor)
		defer cancel()
	}
	options := agent.Options{MQTT: cfg.MQTT, Presence: cfg.Presence, Execution: cfg.Execution, Probe: *probe, RegisterOnly: *registerOnly,
		ResourceLogInterval: time.Duration(cfg.ResourceLogIntervalSeconds) * time.Second}
	if err := agent.Run(ctx, logger, version.Current(), options); err != nil {
		logger.Error("agent_failed", "code", err.Error())
		return 1
	}
	return 0
}
