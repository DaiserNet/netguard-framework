// lite-peer observes opaque EDGE-02 transport probes. It is not Backend.
package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/eclipse/paho.golang/packets"
	"github.com/eclipse/paho.golang/paho"
	"netguard/edge/internal/presence"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "PEER_FAILED", err.Error())
		os.Exit(1)
	}
}

func run() error {
	executable, err := os.Executable()
	if err != nil {
		return errors.New("EXECUTABLE_PATH")
	}
	defaultLab := filepath.Join(filepath.Dir(executable), "../../../..", "netguard-test-lab-lite")
	lab := flag.String("lab", defaultLab, "path to existing netguard-test-lab-lite")
	mode := flag.String("mode", "listen-results", "listen-results, listen-heartbeats, send-command or acl-deny")
	count := flag.Int("count", 3, "heartbeat samples to observe (2..10)")
	wait := flag.Duration("timeout", 90*time.Second, "maximum peer lifetime")
	flag.Parse()
	if flag.NArg() != 0 || *wait <= 0 || *wait > 2*time.Minute {
		return errors.New("INVALID_ARGUMENTS")
	}
	if *mode != "listen-results" && *mode != "listen-heartbeats" && *mode != "send-command" && *mode != "acl-deny" {
		return errors.New("INVALID_MODE")
	}
	f, err := os.Open(filepath.Join(*lab, ".env"))
	if err != nil {
		return errors.New("LAB_ENV_UNREADABLE")
	}
	data, readErr := io.ReadAll(io.LimitReader(f, 65537))
	f.Close()
	if readErr != nil || len(data) > 65536 {
		return errors.New("LAB_ENV_READ_OR_SIZE_ERROR")
	}
	values := make(map[string]string)
	for _, line := range strings.Split(string(data), "\n") {
		line = strings.TrimSuffix(line, "\r")
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		key, value, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		if _, exists := values[key]; exists {
			return errors.New("LAB_ENV_DUPLICATE_KEY")
		}
		values[key] = value
	}
	if values["MQTT_BIND_IP"] != "192.168.50.10" {
		return errors.New("LAB_IP_CHANGED")
	}
	user, password := values["BACKEND_MQTT_USERNAME"], values["BACKEND_MQTT_PASSWORD"]
	if *mode == "acl-deny" {
		user, password = values["PHYSICAL_EDGE_USERNAME"], values["PHYSICAL_EDGE_PASSWORD"]
	}
	if user == "" || password == "" {
		return errors.New("LAB_CREDENTIALS_MISSING")
	}
	ca, err := os.ReadFile(filepath.Join(*lab, ".secrets/certs/ca.crt"))
	if err != nil {
		return errors.New("CA_UNREADABLE")
	}
	roots := x509.NewCertPool()
	if !roots.AppendCertsFromPEM(ca) {
		return errors.New("CA_INVALID")
	}
	ctx, cancel := context.WithTimeout(context.Background(), *wait)
	defer cancel()
	tlsCfg := &tls.Config{MinVersion: tls.VersionTLS12, RootCAs: roots, ServerName: "192.168.50.10"}
	dialer := tls.Dialer{NetDialer: &net.Dialer{Timeout: 5 * time.Second}, Config: tlsCfg}
	conn, err := dialer.DialContext(ctx, "tcp", "192.168.50.10:8883")
	if err != nil {
		return errors.New("TLS_CONNECT_FAILED")
	}
	defer conn.Close()
	messages := make(chan *paho.Publish, 4)
	failed := make(chan struct{}, 1)
	random := make([]byte, 12)
	if _, err := rand.Read(random); err != nil {
		return errors.New("RANDOM_FAILED")
	}
	clientID := "edge02-peer-" + hex.EncodeToString(random)
	client := paho.NewClient(paho.ClientConfig{ClientID: clientID, Conn: packets.NewThreadSafeConn(conn), PacketTimeout: 5 * time.Second,
		OnClientError: func(error) {
			select {
			case failed <- struct{}{}:
			default:
			}
		},
		OnPublishReceived: []func(paho.PublishReceived) (bool, error){func(received paho.PublishReceived) (bool, error) {
			if received.Packet != nil && received.Packet.QoS == 1 && !received.Packet.Retain && len(received.Packet.Payload) <= 16384 {
				select {
				case messages <- received.Packet:
				default:
				}
			}
			return true, nil
		}},
	})
	op, stop := context.WithTimeout(ctx, 5*time.Second)
	ack, err := client.Connect(op, &paho.Connect{ClientID: clientID, KeepAlive: 20, CleanStart: true, UsernameFlag: true, PasswordFlag: true, Username: user, Password: []byte(password)})
	stop()
	if err != nil || ack == nil || ack.ReasonCode != 0 {
		return errors.New("MQTT_CONNECT_FAILED")
	}
	defer client.Disconnect(&paho.Disconnect{ReasonCode: 0})
	base := "netguard/v1/nodes/NG-EDGE-DEV/"
	if *mode == "listen-heartbeats" {
		if *count < 2 || *count > 10 {
			return errors.New("INVALID_HEARTBEAT_COUNT")
		}
		op, stop := context.WithTimeout(ctx, 5*time.Second)
		sub, err := client.Subscribe(op, &paho.Subscribe{Subscriptions: []paho.SubscribeOptions{{Topic: base + "heartbeat", QoS: 1, RetainHandling: 2}}})
		stop()
		if err != nil || sub == nil || len(sub.Reasons) != 1 || sub.Reasons[0] != 1 {
			return errors.New("SUBSCRIBE_FAILED")
		}
		fmt.Println("PEER_READY heartbeat qos=1")
		var previous time.Time
		var lastUptime int64
		for i := 0; i < *count; i++ {
			select {
			case message := <-messages:
				var hb presence.Heartbeat
				if message.Topic != base+"heartbeat" || json.Unmarshal(message.Payload, &hb) != nil || hb.NodeID != "NG-EDGE-DEV" || hb.Status != "ACTIVE" || hb.FirmwareVersion == "" || hb.UptimeMS < 0 || (i > 0 && hb.UptimeMS < lastUptime) {
					return errors.New("HEARTBEAT_INVALID")
				}
				now := time.Now()
				gap := int64(0)
				if !previous.IsZero() {
					gap = now.Sub(previous).Milliseconds()
				}
				previous = now
				lastUptime = hb.UptimeMS
				if err := json.NewEncoder(os.Stdout).Encode(map[string]any{"event": "heartbeat_received", "nodeId": hb.NodeID, "status": hb.Status, "firmwareVersion": hb.FirmwareVersion, "uptimeMs": hb.UptimeMS, "spacingMs": gap, "qos": message.QoS}); err != nil {
					return errors.New("PEER_OUTPUT_FAILED")
				}
			case <-failed:
				return errors.New("CONNECTION_LOST")
			case <-ctx.Done():
				return errors.New("PEER_TIMEOUT")
			}
		}
		return nil
	}
	if *mode == "listen-results" {
		op, stop := context.WithTimeout(ctx, 5*time.Second)
		sub, err := client.Subscribe(op, &paho.Subscribe{Subscriptions: []paho.SubscribeOptions{{Topic: base + "results", QoS: 1, RetainHandling: 2}}})
		stop()
		if err != nil || sub == nil || len(sub.Reasons) != 1 || sub.Reasons[0] != 1 {
			return errors.New("SUBSCRIBE_FAILED")
		}
		fmt.Println("PEER_READY qos=1")
		select {
		case message := <-messages:
			var payload struct {
				Kind    string `json:"kind"`
				ProbeID string `json:"probeId"`
			}
			if message.Topic != base+"results" || json.Unmarshal(message.Payload, &payload) != nil || payload.Kind != "ng-edge-transport-probe" || payload.ProbeID == "" {
				return errors.New("UNEXPECTED_PAYLOAD")
			}
			return json.NewEncoder(os.Stdout).Encode(map[string]any{"event": "probe_received", "topic": message.Topic, "probeId": payload.ProbeID, "payload_sha256": fmt.Sprintf("%x", sha256.Sum256(message.Payload))})
		case <-failed:
			return errors.New("CONNECTION_LOST")
		case <-ctx.Done():
			return errors.New("PEER_TIMEOUT")
		}
	}
	topic := base + "commands"
	payload, _ := json.Marshal(map[string]string{"kind": "ng-edge-transport-probe", "probeId": hex.EncodeToString(random)})
	if *mode == "acl-deny" {
		topic = "netguard/v1/nodes/NG-MICRO-DEV/results"
	}
	op, stop = context.WithTimeout(ctx, 5*time.Second)
	pub, err := client.Publish(op, &paho.Publish{Topic: topic, Payload: payload, QoS: 1, Retain: false})
	stop()
	if *mode == "acl-deny" {
		if pub == nil || pub.ReasonCode != 0x87 {
			return errors.New("ACL_NOT_CONFIRMED")
		}
		fmt.Println("ACL_DENIAL_OBSERVED reason_code=135")
		return nil
	}
	if err != nil || pub == nil || (pub.ReasonCode != 0 && pub.ReasonCode != 0x10) {
		return errors.New("PUBLISH_UNCONFIRMED")
	}
	return json.NewEncoder(os.Stdout).Encode(map[string]any{"event": "command_probe_puback", "executed": false, "reason_code": pub.ReasonCode, "payload_sha256": fmt.Sprintf("%x", sha256.Sum256(payload))})
}
