package mqtt

import (
	"context"
	"crypto/sha256"
	"crypto/tls"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"math/rand/v2"
	"net"
	"net/url"
	"slices"
	"sync"
	"time"

	"github.com/eclipse/paho.golang/autopaho"
	"github.com/eclipse/paho.golang/packets"
	"github.com/eclipse/paho.golang/paho"
	"netguard/edge/internal/config"
)

const operationTimeout = 5 * time.Second

type Message struct {
	Topic   string
	Payload []byte
}
type connection struct {
	manager    *autopaho.ConnectionManager
	generation uint64
}

type Client struct {
	manager     *autopaho.ConnectionManager
	ctx         context.Context
	cancel      context.CancelFunc
	logger      *slog.Logger
	topics      Topics
	up          chan connection
	changed     chan struct{}
	workerDone  chan struct{}
	failed      chan struct{}
	failOnce    sync.Once
	failure     error
	stateMu     sync.Mutex
	ready       bool
	generation  uint64
	messages    chan Message
	rejections  chan Message
	publishSlot chan struct{}
}

func reconnectBackoff(attempt int) time.Duration {
	if attempt <= 0 {
		return 0
	}
	base := 2 * time.Second
	for i := 1; i < attempt && base < 30*time.Second; i++ {
		base *= 2
	}
	if base > 30*time.Second {
		base = 30 * time.Second
	}
	return base/2 + time.Duration(rand.Int64N(int64(base/2)+1))
}

func New(parent context.Context, cfg config.MQTTConfig, logger *slog.Logger) (*Client, error) {
	u, tlsConfig, password, err := prepare(cfg)
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithCancel(parent)
	c := &Client{ctx: ctx, cancel: cancel, logger: logger, topics: NodeTopics(cfg),
		up: make(chan connection, 1), changed: make(chan struct{}, 1), workerDone: make(chan struct{}),
		failed: make(chan struct{}), messages: make(chan Message, 8), rejections: make(chan Message, 8), publishSlot: make(chan struct{}, 1)}
	clientCfg := autopaho.ClientConfig{
		ServerUrls: []*url.URL{u}, TlsCfg: tlsConfig, KeepAlive: 20, ConnectTimeout: operationTimeout,
		CleanStartOnInitialConnection: true, SessionExpiryInterval: 0, ReconnectBackoff: reconnectBackoff,
		ConnectUsername: cfg.Username, ConnectPassword: password,
		// Always use a direct TLS connection to the configured lab broker, even
		// if the host has proxy environment variables for its Internet interface.
		AttemptConnection: func(ctx context.Context, _ autopaho.ClientConfig, _ *url.URL) (net.Conn, error) {
			dialer := tls.Dialer{NetDialer: &net.Dialer{Timeout: operationTimeout}, Config: tlsConfig}
			conn, err := dialer.DialContext(ctx, "tcp", u.Host)
			if err != nil {
				return nil, err
			}
			return packets.NewThreadSafeConn(conn), nil
		},
		OnConnectionUp: func(cm *autopaho.ConnectionManager, _ *paho.Connack) {
			c.stateMu.Lock()
			c.ready = false
			c.generation++
			generation := c.generation
			c.stateMu.Unlock()
			logger.Info("mqtt_connected", "protocol", 5, "tls", true, "generation", generation)
			select {
			case c.up <- connection{cm, generation}:
			default:
				select {
				case <-c.up:
				default:
				}
				select {
				case c.up <- connection{cm, generation}:
				default:
				}
			}
		},
		OnConnectionDown: func() bool {
			c.stateMu.Lock()
			c.ready = false
			c.generation++
			c.stateMu.Unlock()
			if ctx.Err() == nil {
				logger.Warn("mqtt_connection_lost")
			}
			return ctx.Err() == nil
		},
		OnConnectError: func(err error) {
			if ctx.Err() != nil {
				return
			}
			code, permanent := connectError(err)
			logger.Warn("mqtt_connect_failed", "code", code, "retry", !permanent)
			if permanent {
				c.fail(errors.New(code))
			}
		},
		ConnectPacketBuilder: func(p *paho.Connect, _ *url.URL) (*paho.Connect, error) {
			// No retained will or business heartbeat. Fresh session on every
			// connection; subscriptions are explicitly restored after CONNACK.
			p.CleanStart = true
			receive := uint16(8)
			maxPacket := uint32(64 * 1024)
			p.Properties = &paho.ConnectProperties{ReceiveMaximum: &receive, MaximumPacketSize: &maxPacket}
			return p, nil
		},
		ClientConfig: paho.ClientConfig{ClientID: cfg.ClientID, PacketTimeout: operationTimeout,
			OnPublishReceived: []func(paho.PublishReceived) (bool, error){c.receive},
			OnClientError: func(error) {
				if ctx.Err() == nil {
					logger.Warn("mqtt_io_error")
				}
			},
			OnServerDisconnect: func(d *paho.Disconnect) {
				if ctx.Err() == nil {
					logger.Warn("mqtt_server_disconnect", "reason_code", d.ReasonCode)
				}
			},
		},
	}
	cm, err := autopaho.NewConnection(ctx, clientCfg)
	if err != nil {
		cancel()
		return nil, errors.New("MQTT_START_FAILED")
	}
	c.manager = cm
	go c.subscribeWorker()
	return c, nil
}

func connectError(err error) (string, bool) {
	var verify *tls.CertificateVerificationError
	if errors.As(err, &verify) {
		return "MQTT_TLS_VERIFY_FAILED", true
	}
	var ack *autopaho.ConnackError
	if errors.As(err, &ack) {
		if ack.ReasonCode == 0x88 || ack.ReasonCode == 0x89 || ack.ReasonCode == 0x9f {
			return "MQTT_BROKER_UNAVAILABLE", false
		}
		if ack.ReasonCode == 0x86 || ack.ReasonCode == 0x87 {
			return "MQTT_AUTH_REJECTED", true
		}
		return "MQTT_CONNACK_REJECTED", true
	}
	return "MQTT_NETWORK_ERROR", false
}

func (c *Client) fail(err error) {
	c.failOnce.Do(func() { c.failure = err; close(c.failed); c.cancel() })
}
func (c *Client) Failure() <-chan struct{} { return c.failed }
func (c *Client) Err() error {
	select {
	case <-c.failed:
		return c.failure
	default:
		return nil
	}
}
func (c *Client) Messages() <-chan Message   { return c.messages }
func (c *Client) Rejections() <-chan Message { return c.rejections }

func (c *Client) subscribeWorker() {
	defer close(c.workerDone)
	for {
		select {
		case <-c.ctx.Done():
			return
		case event := <-c.up:
			op, cancel := context.WithTimeout(c.ctx, operationTimeout)
			ack, err := event.manager.Subscribe(op, &paho.Subscribe{Subscriptions: []paho.SubscribeOptions{{Topic: c.topics.Command, QoS: 1, RetainHandling: 2}}})
			cancel()
			if c.ctx.Err() != nil {
				return
			}
			c.stateMu.Lock()
			current := event.generation == c.generation
			c.stateMu.Unlock()
			if !current {
				continue
			}
			// Paho may return a SUBACK and an error together on broker denial.
			// Preserve that explicit rejection instead of labelling it I/O failure.
			if ack != nil && (len(ack.Reasons) != 1 || ack.Reasons[0] != 1) {
				c.fail(errors.New("MQTT_SUBACK_QOS1_REJECTED"))
				return
			}
			if err != nil {
				if errors.Is(err, autopaho.ConnectionDownError) || errors.Is(err, paho.ErrConnectionLost) || errors.Is(err, net.ErrClosed) || errors.Is(err, io.EOF) {
					continue
				}
				c.fail(errors.New("MQTT_SUBSCRIBE_FAILED"))
				return
			}
			if ack == nil {
				c.fail(errors.New("MQTT_SUBSCRIBE_FAILED"))
				return
			}
			c.stateMu.Lock()
			current = event.generation == c.generation
			if current {
				c.ready = true
			}
			c.stateMu.Unlock()
			if !current {
				continue
			}
			c.logger.Info("mqtt_subscribed", "topic", c.topics.Command, "qos", 1, "generation", event.generation)
			select {
			case c.changed <- struct{}{}:
			default:
			}
		}
	}
}

func (c *Client) AwaitReady(ctx context.Context) error {
	for {
		if err := c.Err(); err != nil {
			return err
		}
		if c.isReady() {
			return nil
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-c.ctx.Done():
			if err := c.Err(); err != nil {
				return err
			}
			return c.ctx.Err()
		case <-c.changed:
		}
	}
}

func (c *Client) isReady() bool {
	c.stateMu.Lock()
	defer c.stateMu.Unlock()
	return c.ready && c.ctx.Err() == nil
}

func (c *Client) receive(received paho.PublishReceived) (bool, error) {
	p := received.Packet
	if c.ctx.Err() != nil {
		return true, nil
	}
	if p == nil || p.Topic != c.topics.Command || p.QoS != 1 || p.Retain || len(p.Payload) > MaxPayloadBytes {
		c.logger.Warn("mqtt_message_dropped", "code", "MQTT_ENVELOPE_REJECTED")
		return true, nil
	}
	message := Message{Topic: p.Topic, Payload: append([]byte(nil), p.Payload...)}
	select {
	case c.messages <- message:
	default:
		c.logger.Warn("mqtt_message_dropped", "code", "MQTT_RECEIVE_BUFFER_FULL")
		select {
		case c.rejections <- message:
		default:
			c.logger.Warn("mqtt_rejection_buffer_full")
		}
	}
	return true, nil
}

func (c *Client) Publish(ctx context.Context, topic string, payload []byte) error {
	return c.publish(ctx, topic, payload, false)
}

// PublishDurable refuses to retire an audit item when the broker explicitly
// reports no matching subscriber. It still cannot claim an application ACK.
func (c *Client) PublishDurable(ctx context.Context, topic string, payload []byte) error {
	return c.publish(ctx, topic, payload, true)
}

func (c *Client) publish(ctx context.Context, topic string, payload []byte, requireSubscriber bool) error {
	if !slices.Contains(c.topics.Publish, topic) {
		return errors.New("MQTT_TOPIC_NOT_ALLOWED")
	}
	if len(payload) == 0 || len(payload) > MaxPayloadBytes {
		return errors.New("MQTT_PAYLOAD_SIZE_INVALID")
	}
	if err := c.Err(); err != nil {
		return err
	}
	if !c.isReady() {
		return errors.New("MQTT_NOT_READY")
	}
	op, cancel := context.WithTimeout(ctx, operationTimeout)
	defer cancel()
	select {
	case c.publishSlot <- struct{}{}:
		defer func() { <-c.publishSlot }()
	case <-c.ctx.Done():
		return errors.New("MQTT_NOT_READY")
	case <-op.Done():
		return errors.New("MQTT_PUBLISH_TIMEOUT")
	}
	if !c.isReady() {
		return errors.New("MQTT_NOT_READY")
	}
	ack, err := c.manager.Publish(op, &paho.Publish{QoS: 1, Retain: false, Topic: topic, Payload: append([]byte(nil), payload...)})
	if ack != nil && ack.ReasonCode >= 0x80 {
		return fmt.Errorf("MQTT_PUBACK_REJECTED_%02X", ack.ReasonCode)
	}
	if ack != nil && ack.ReasonCode != 0 && ack.ReasonCode != 0x10 {
		return errors.New("MQTT_PUBACK_REASON_INVALID")
	}
	if requireSubscriber && ack != nil && ack.ReasonCode == 0x10 {
		return errors.New("MQTT_NO_MATCHING_SUBSCRIBERS")
	}
	if err != nil || ack == nil {
		return errors.New("MQTT_PUBLISH_UNCONFIRMED")
	}
	c.logger.Info("mqtt_published", "topic", topic, "qos", 1, "reason_code", ack.ReasonCode, "payload_sha256", fmt.Sprintf("%x", sha256.Sum256(payload)))
	return nil
}

func (c *Client) Close(ctx context.Context) error {
	c.cancel()
	if err := c.manager.Disconnect(ctx); err != nil {
		return errors.New("MQTT_SHUTDOWN_TIMEOUT")
	}
	select {
	case <-c.workerDone:
		c.logger.Info("mqtt_stopped")
		return nil
	case <-ctx.Done():
		return errors.New("MQTT_SHUTDOWN_TIMEOUT")
	}
}
