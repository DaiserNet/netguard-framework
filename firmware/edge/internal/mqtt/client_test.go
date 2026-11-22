package mqtt

import (
	"bytes"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/pem"
	"errors"
	"io"
	"log/slog"
	"math/big"
	"net"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/eclipse/paho.golang/packets"
	"github.com/eclipse/paho.golang/paho"
	"netguard/edge/internal/config"
)

// This is a bounded, loopback-only MQTT packet fixture, not an EMQX substitute.
// It implements only packets needed to exercise the real Paho client.
type fixtureOptions struct {
	authReject bool
	suback     byte
	puback     byte
	noPuback   bool
	mismatch   bool
	expired    bool
	mutual     bool
}
type observation struct {
	kind      byte
	connect   *packets.Connect
	publish   *packets.Publish
	subscribe *packets.Subscribe
}
type fixture struct {
	listener    net.Listener
	mu          sync.Mutex
	connections map[net.Conn]bool
	wg          sync.WaitGroup
	events      chan observation
	count       atomic.Int32
	options     fixtureOptions
}

type lockedBuffer struct {
	sync.Mutex
	data bytes.Buffer
}

func (b *lockedBuffer) Write(p []byte) (int, error) {
	b.Lock()
	defer b.Unlock()
	return b.data.Write(p)
}
func (b *lockedBuffer) String() string { b.Lock(); defer b.Unlock(); return b.data.String() }

func keyAndCert(t *testing.T, template, parent *x509.Certificate, signer *ecdsa.PrivateKey) ([]byte, []byte, *ecdsa.PrivateKey) {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	if parent == nil {
		parent = template
		signer = key
	}
	der, err := x509.CreateCertificate(rand.Reader, template, parent, &key.PublicKey, signer)
	if err != nil {
		t.Fatal(err)
	}
	keyDER, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		t.Fatal(err)
	}
	return pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}), pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: keyDER}), key
}

func newFixture(t *testing.T, opts fixtureOptions) (*fixture, config.MQTTConfig) {
	t.Helper()
	now := time.Now()
	dir := t.TempDir()
	ca := &x509.Certificate{SerialNumber: big.NewInt(1), Subject: pkix.Name{CommonName: "edge02-fixture-ca"}, NotBefore: now.Add(-time.Hour), NotAfter: now.Add(time.Hour), IsCA: true, BasicConstraintsValid: true, KeyUsage: x509.KeyUsageCertSign | x509.KeyUsageDigitalSignature}
	caPEM, _, caKey := keyAndCert(t, ca, nil, nil)
	server := &x509.Certificate{SerialNumber: big.NewInt(2), NotBefore: now.Add(-time.Hour), NotAfter: now.Add(time.Hour), KeyUsage: x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}, IPAddresses: []net.IP{net.ParseIP("127.0.0.1")}}
	if opts.mismatch {
		server.IPAddresses = nil
		server.DNSNames = []string{"other.invalid"}
	}
	if opts.expired {
		server.NotBefore = now.Add(-2 * time.Hour)
		server.NotAfter = now.Add(-time.Hour)
	}
	serverPEM, serverKey, _ := keyAndCert(t, server, ca, caKey)
	pair, err := tls.X509KeyPair(serverPEM, serverKey)
	if err != nil {
		t.Fatal(err)
	}
	tlsCfg := &tls.Config{MinVersion: tls.VersionTLS12, Certificates: []tls.Certificate{pair}}
	if opts.mutual {
		tlsCfg.ClientAuth = tls.RequireAndVerifyClientCert
		tlsCfg.ClientCAs = x509.NewCertPool()
		tlsCfg.ClientCAs.AppendCertsFromPEM(caPEM)
	}
	listener, err := tls.Listen("tcp", "127.0.0.1:0", tlsCfg)
	if err != nil {
		t.Fatal(err)
	}
	f := &fixture{listener: listener, connections: make(map[net.Conn]bool), events: make(chan observation, 64), options: opts}
	f.wg.Add(1)
	go func() {
		defer f.wg.Done()
		for {
			conn, err := listener.Accept()
			if err != nil {
				return
			}
			conn = packets.NewThreadSafeConn(conn)
			f.mu.Lock()
			f.connections[conn] = true
			f.mu.Unlock()
			f.count.Add(1)
			f.wg.Add(1)
			go f.serve(conn)
		}
	}()
	t.Cleanup(func() {
		listener.Close()
		f.drop()
		done := make(chan struct{})
		go func() { f.wg.Wait(); close(done) }()
		select {
		case <-done:
		case <-time.After(3 * time.Second):
			t.Error("fixture connections did not close")
		}
	})
	write := func(name string, data []byte) string {
		path := filepath.Join(dir, name)
		if err := os.WriteFile(path, data, 0600); err != nil {
			t.Fatal(err)
		}
		return path
	}
	cfg := config.MQTTConfig{Enabled: true, Profile: "lite", BrokerURL: "tls://" + listener.Addr().String(), NodeID: "NG-EDGE-DEV", ClientID: "edge02-fixture", Username: "ng-edge-dev", CAFile: write("ca.crt", caPEM), PasswordFile: write("password.txt", []byte("fixture-password\n"))}
	if opts.mutual {
		cfg.Profile = "backend"
		cfg.NodeID = "edge-fixture"
		cfg.Username = cfg.NodeID
		cert := &x509.Certificate{SerialNumber: big.NewInt(3), Subject: pkix.Name{CommonName: cfg.NodeID}, NotBefore: now.Add(-time.Hour), NotAfter: now.Add(time.Hour), KeyUsage: x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageClientAuth}}
		certPEM, keyPEM, _ := keyAndCert(t, cert, ca, caKey)
		cfg.ClientCertFile = write("client.crt", certPEM)
		cfg.ClientKeyFile = write("client.key", keyPEM)
	}
	return f, cfg
}

func (f *fixture) write(conn net.Conn, kind byte, edit func(*packets.ControlPacket)) error {
	p := packets.NewControlPacket(kind)
	if edit != nil {
		edit(p)
	}
	_, err := p.WriteTo(conn)
	return err
}
func (f *fixture) serve(conn net.Conn) {
	defer f.wg.Done()
	defer conn.Close()
	defer func() { f.mu.Lock(); delete(f.connections, conn); f.mu.Unlock() }()
	conn.SetDeadline(time.Now().Add(20 * time.Second))
	for {
		p, err := packets.ReadPacket(conn)
		if err != nil {
			return
		}
		event := observation{kind: p.Type}
		switch packet := p.Content.(type) {
		case *packets.Connect:
			event.connect = packet
			f.events <- event
			if f.write(conn, packets.CONNACK, func(p *packets.ControlPacket) {
				if f.options.authReject {
					p.Content.(*packets.Connack).ReasonCode = 0x86
				}
			}) != nil {
				return
			}
			if f.options.authReject {
				return
			}
			continue
		case *packets.Subscribe:
			event.subscribe = packet
			if f.write(conn, packets.SUBACK, func(p *packets.ControlPacket) {
				ack := p.Content.(*packets.Suback)
				ack.PacketID = packet.PacketID
				ack.Reasons = []byte{f.options.suback}
			}) != nil {
				return
			}
		case *packets.Publish:
			event.publish = packet
			if !f.options.noPuback && f.write(conn, packets.PUBACK, func(p *packets.ControlPacket) {
				ack := p.Content.(*packets.Puback)
				ack.PacketID = packet.PacketID
				ack.ReasonCode = f.options.puback
			}) != nil {
				return
			}
		case *packets.Pingreq:
			if f.write(conn, packets.PINGRESP, nil) != nil {
				return
			}
			continue
		case *packets.Disconnect:
			f.events <- event
			return
		}
		f.events <- event
	}
}
func (f *fixture) drop() {
	f.mu.Lock()
	defer f.mu.Unlock()
	for conn := range f.connections {
		conn.Close()
	}
}
func (f *fixture) send(topic string, payload []byte) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	for conn := range f.connections {
		return f.write(conn, packets.PUBLISH, func(p *packets.ControlPacket) {
			packet := p.Content.(*packets.Publish)
			packet.Topic = topic
			packet.Payload = payload
			packet.QoS = 1
			packet.PacketID = 400
		})
	}
	return errors.New("no fixture connection")
}
func (f *fixture) next(t *testing.T, kind byte) observation {
	t.Helper()
	timer := time.NewTimer(8 * time.Second)
	defer timer.Stop()
	for {
		select {
		case event := <-f.events:
			if event.kind == kind {
				return event
			}
		case <-timer.C:
			t.Fatal("timed out waiting for MQTT packet")
			return observation{}
		}
	}
}

func startClient(t *testing.T, cfg config.MQTTConfig) (*Client, *lockedBuffer) {
	t.Helper()
	out := new(lockedBuffer)
	client, err := New(context.Background(), cfg, slog.New(slog.NewJSONHandler(out, nil)))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		if err := client.Close(ctx); err != nil {
			t.Error(err)
		}
		if strings.Contains(out.String(), "fixture-password") {
			t.Error("password leaked into logs")
		}
	})
	return client, out
}
func ready(t *testing.T, c *Client) {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	if err := c.AwaitReady(ctx); err != nil {
		t.Fatal(err)
	}
}

func TestMQTT5TLSSubscribePublishReceiveAndClose(t *testing.T) {
	f, cfg := newFixture(t, fixtureOptions{suback: 1})
	c, _ := startClient(t, cfg)
	ready(t, c)
	connect := f.next(t, packets.CONNECT).connect
	if connect.ProtocolVersion != 5 || !connect.CleanStart || connect.ClientID != cfg.ClientID || connect.Username != cfg.Username || string(connect.Password) != "fixture-password" {
		t.Fatal("CONNECT properties or credentials incorrect")
	}
	sub := f.next(t, packets.SUBSCRIBE).subscribe
	if len(sub.Subscriptions) != 1 || sub.Subscriptions[0].Topic != NodeTopics(cfg).Command || sub.Subscriptions[0].QoS != 1 || sub.Subscriptions[0].RetainHandling != 2 {
		t.Fatal("invalid subscription")
	}
	payload := []byte("opaque-transport-test")
	if err := c.Publish(context.Background(), NodeTopics(cfg).ProbeResult, payload); err != nil {
		t.Fatal(err)
	}
	publish := f.next(t, packets.PUBLISH).publish
	if publish.QoS != 1 || publish.Retain || publish.Topic != NodeTopics(cfg).ProbeResult || !bytes.Equal(publish.Payload, payload) {
		t.Fatal("invalid publication")
	}
	if err := f.send(NodeTopics(cfg).Command, payload); err != nil {
		t.Fatal(err)
	}
	select {
	case msg := <-c.Messages():
		if msg.Topic != NodeTopics(cfg).Command || !bytes.Equal(msg.Payload, payload) {
			t.Fatal("wrong message")
		}
	case <-time.After(3 * time.Second):
		t.Fatal("message not received")
	}
	f.next(t, packets.PUBACK)
	if err := c.Publish(context.Background(), "netguard/v1/nodes/NG-MICRO-DEV/results", payload); err == nil {
		t.Fatal("cross-node publish allowed")
	}
	if err := c.Publish(context.Background(), NodeTopics(cfg).ProbeResult, make([]byte, MaxPayloadBytes+1)); err == nil {
		t.Fatal("oversized publish allowed")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	if err := c.Close(ctx); err != nil {
		t.Fatal(err)
	}
	f.next(t, packets.DISCONNECT)
	if err := c.Publish(context.Background(), NodeTopics(cfg).ProbeResult, payload); err == nil {
		t.Fatal("publish after close allowed")
	}
}

func TestReconnectRestoresSubscription(t *testing.T) {
	f, cfg := newFixture(t, fixtureOptions{suback: 1})
	c, _ := startClient(t, cfg)
	ready(t, c)
	f.next(t, packets.SUBSCRIBE)
	f.drop()
	f.next(t, packets.CONNECT)
	f.next(t, packets.SUBSCRIBE)
	ready(t, c)
	if f.count.Load() < 2 {
		t.Fatal("no reconnection")
	}
	if err := f.send(NodeTopics(cfg).Command, []byte("after-reconnect")); err != nil {
		t.Fatal(err)
	}
	select {
	case message := <-c.Messages():
		if string(message.Payload) != "after-reconnect" {
			t.Fatal("wrong reconnected message")
		}
	case <-time.After(3 * time.Second):
		t.Fatal("subscription not usable after reconnect")
	}
}

func TestTLSAndAuthRejections(t *testing.T) {
	for _, tc := range []struct {
		name string
		opts fixtureOptions
		code string
	}{
		{"hostname", fixtureOptions{suback: 1, mismatch: true}, "MQTT_TLS_VERIFY_FAILED"},
		{"expired", fixtureOptions{suback: 1, expired: true}, "MQTT_TLS_VERIFY_FAILED"},
		{"credentials", fixtureOptions{suback: 1, authReject: true}, "MQTT_AUTH_REJECTED"},
		{"subscription denied", fixtureOptions{suback: 0x87}, "MQTT_SUBACK_QOS1_REJECTED"},
		{"qos downgraded", fixtureOptions{suback: 0}, "MQTT_SUBACK_QOS1_REJECTED"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			_, cfg := newFixture(t, tc.opts)
			c, _ := startClient(t, cfg)
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			err := c.AwaitReady(ctx)
			if err == nil || err.Error() != tc.code {
				t.Fatalf("expected %s, got %v", tc.code, err)
			}
		})
	}
	t.Run("wrong CA", func(t *testing.T) {
		_, cfg := newFixture(t, fixtureOptions{suback: 1})
		_, other := newFixture(t, fixtureOptions{suback: 1})
		cfg.CAFile = other.CAFile
		c, _ := startClient(t, cfg)
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if err := c.AwaitReady(ctx); err == nil || err.Error() != "MQTT_TLS_VERIFY_FAILED" {
			t.Fatalf("wrong CA accepted: %v", err)
		}
	})
}

func TestPubackDenialAndTimeout(t *testing.T) {
	for _, tc := range []struct {
		name string
		opts fixtureOptions
		code string
	}{
		{"denied", fixtureOptions{suback: 1, puback: 0x87}, "MQTT_PUBACK_REJECTED_87"},
		{"missing acknowledgement", fixtureOptions{suback: 1, noPuback: true}, "MQTT_PUBLISH_UNCONFIRMED"},
		{"invalid reason", fixtureOptions{suback: 1, puback: 1}, "MQTT_PUBACK_REASON_INVALID"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			_, cfg := newFixture(t, tc.opts)
			c, _ := startClient(t, cfg)
			ready(t, c)
			ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
			defer cancel()
			err := c.Publish(ctx, NodeTopics(cfg).ProbeResult, []byte("test"))
			if err == nil || err.Error() != tc.code {
				t.Fatalf("expected %s, got %v", tc.code, err)
			}
		})
	}
}

func TestMutualTLSBackendProfile(t *testing.T) {
	f, cfg := newFixture(t, fixtureOptions{suback: 1, mutual: true})
	c, _ := startClient(t, cfg)
	ready(t, c)
	if f.next(t, packets.SUBSCRIBE).subscribe.Subscriptions[0].Topic != "netguard/nodes/edge-fixture/command" {
		t.Fatal("wrong backend topic")
	}
	if err := c.Publish(context.Background(), "netguard/nodes/edge-fixture/result", []byte("opaque transport only")); err != nil {
		t.Fatal(err)
	}
}

func TestDurablePublishRetainsWhenNoSubscriber(t *testing.T) {
	_, cfg := newFixture(t, fixtureOptions{suback: 1, puback: 16})
	c, _ := startClient(t, cfg)
	ready(t, c)
	topic := NodeTopics(cfg).ProbeResult
	if err := c.Publish(context.Background(), topic, []byte("legacy")); err != nil {
		t.Fatal(err)
	}
	if err := c.PublishDurable(context.Background(), topic, []byte("durable")); err == nil || err.Error() != "MQTT_NO_MATCHING_SUBSCRIBERS" {
		t.Fatal("unobserved durable event was discarded", err)
	}
}

func TestReceiveLimitsAndBackoff(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	c := &Client{ctx: ctx, logger: slog.New(slog.NewTextHandler(io.Discard, nil)), topics: Topics{Command: "node/command"}, messages: make(chan Message, 8)}
	for _, p := range []*paho.Publish{{Topic: "other", QoS: 1}, {Topic: "node/command", QoS: 0}, {Topic: "node/command", QoS: 1, Retain: true}, {Topic: "node/command", QoS: 1, Payload: make([]byte, MaxPayloadBytes+1)}} {
		c.receive(paho.PublishReceived{Packet: p})
	}
	if len(c.messages) != 0 {
		t.Fatal("invalid envelope delivered")
	}
	for i := 0; i < 100; i++ {
		c.receive(paho.PublishReceived{Packet: &paho.Publish{Topic: "node/command", QoS: 1, Payload: []byte("x")}})
	}
	if len(c.messages) != 8 {
		t.Fatal("receive buffer is not bounded")
	}
	if reconnectBackoff(0) != 0 {
		t.Fatal("first attempt delayed")
	}
	for _, attempt := range []int{1, 2, 3, 4, 5, 1000000} {
		delay := reconnectBackoff(attempt)
		if delay < time.Second || delay > 30*time.Second {
			t.Fatal("reconnect delay out of bounds")
		}
	}
}

func TestLocalMaterialValidation(t *testing.T) {
	_, cfg := newFixture(t, fixtureOptions{suback: 1})
	if err := CheckFiles(cfg); err != nil {
		t.Fatal(err)
	}
	cfg.CAFile = filepath.Join(t.TempDir(), "missing")
	if err := CheckFiles(cfg); err == nil {
		t.Fatal("missing CA accepted")
	}
}
