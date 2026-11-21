package presence

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"math/rand/v2"
	"mime"
	"net/http"
	"net/netip"
	"slices"
	"time"

	"netguard/edge/internal/config"
	"netguard/edge/internal/version"
)

const maxResponseBytes = 16 * 1024

type Registration struct {
	NodeID          string   `json:"nodeId"`
	FirmwareVersion string   `json:"firmwareVersion"`
	IPAddress       string   `json:"ipAddress"`
	LogicalSegment  string   `json:"logicalSegment"`
	NodeType        string   `json:"nodeType"`
	Architecture    string   `json:"architecture"`
	Capabilities    []string `json:"capabilities"`
}

type Node struct {
	NodeID          string   `json:"nodeId"`
	FirmwareVersion string   `json:"firmwareVersion"`
	IP              string   `json:"ip"`
	LogicalSegment  string   `json:"logicalSegment"`
	NodeType        string   `json:"nodeType"`
	Architecture    string   `json:"architecture"`
	Capabilities    []string `json:"capabilities"`
	Status          string   `json:"status"`
	RegisteredAt    string   `json:"registeredAt"`
	LastActivityAt  string   `json:"lastActivityAt"`
}

type RegistrationError struct {
	Code      string
	Temporary bool
	Status    int
}

func (e *RegistrationError) Error() string { return e.Code }

type HTTPDoer interface {
	Do(*http.Request) (*http.Response, error)
}

type Registrar struct {
	Capabilities []string
	Doer         HTTPDoer
	IP           func(context.Context) (string, error)
	Wait         func(context.Context, time.Duration) error
	Jitter       func(time.Duration) time.Duration
	Logger       *slog.Logger
}

func NewHTTPClient() *http.Client {
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.Proxy = nil
	transport.TLSClientConfig = &tls.Config{MinVersion: tls.VersionTLS12}
	transport.MaxIdleConns = 1
	transport.MaxIdleConnsPerHost = 1
	transport.MaxConnsPerHost = 1
	return &http.Client{Timeout: 5 * time.Second, Transport: transport, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
}

func NewRegistrar(ip func(context.Context) (string, error), logger *slog.Logger) *Registrar {
	return &Registrar{Doer: NewHTTPClient(), IP: ip, Wait: Wait, Jitter: defaultJitter, Logger: logger}
}
func (r *Registrar) Close() {
	if client, ok := r.Doer.(interface{ CloseIdleConnections() }); ok {
		client.CloseIdleConnections()
	}
}

func Wait(ctx context.Context, delay time.Duration) error {
	timer := time.NewTimer(delay)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return nil
	}
}
func BaseBackoff(failure int) time.Duration {
	base := 2 * time.Second
	for i := 0; i < failure && base < 30*time.Second; i++ {
		base *= 2
	}
	if base > 30*time.Second {
		base = 30 * time.Second
	}
	return base
}
func defaultJitter(base time.Duration) time.Duration {
	spread := base / 5
	delay := base - spread + time.Duration(rand.Int64N(int64(2*spread)+1))
	if delay > 30*time.Second {
		delay = 30 * time.Second
	}
	return delay
}

// Register retries only transient failures, resampling the interface address
// for each attempt. No duplicate identity or concurrent HTTP request is made.
func (r *Registrar) Register(ctx context.Context, cfg config.PresenceConfig, info version.Info) (Node, error) {
	for failure := 0; ; failure++ {
		if err := ctx.Err(); err != nil {
			return Node{}, err
		}
		ip, err := r.IP(ctx)
		var node Node
		if err != nil {
			code, temporary := "REGISTRATION_IPV4_UNAVAILABLE", true
			if err.Error() == "PRESENCE_INTERFACE_NOT_FOUND" || err.Error() == "PRESENCE_INTERFACE_AMBIGUOUS_IPV4" {
				code, temporary = err.Error(), false
			}
			err = &RegistrationError{Code: code, Temporary: temporary}
		} else {
			capabilities := append([]string{}, r.Capabilities...)
			request := Registration{cfg.NodeID, info.Version, ip, cfg.LogicalSegment, "ORANGE_PI", info.Arch, capabilities}
			node, err = r.attempt(ctx, cfg.RegisterURL, request)
		}
		if err == nil {
			r.Logger.Info("node_registered", "node_id", node.NodeID, "ip", node.IP, "node_type", node.NodeType, "capabilities_count", len(node.Capabilities))
			return node, nil
		}
		if ctx.Err() != nil {
			return Node{}, ctx.Err()
		}
		var failureInfo *RegistrationError
		if !errors.As(err, &failureInfo) {
			return Node{}, errors.New("REGISTRATION_FAILED")
		}
		r.Logger.Warn("registration_failed", "code", failureInfo.Code, "http_status", failureInfo.Status, "retry", failureInfo.Temporary)
		if !failureInfo.Temporary {
			return Node{}, failureInfo
		}
		delay := r.Jitter(BaseBackoff(failure))
		if delay < time.Millisecond || delay > 30*time.Second {
			return Node{}, errors.New("REGISTRATION_BACKOFF_INVALID")
		}
		r.Logger.Info("registration_retry_scheduled", "delay_ms", delay.Milliseconds(), "attempt", failure+1)
		if err := r.Wait(ctx, delay); err != nil {
			return Node{}, err
		}
	}
}

func (r *Registrar) attempt(ctx context.Context, url string, payload Registration) (Node, error) {
	bad := func(code string, temporary bool, status int) (Node, error) {
		return Node{}, &RegistrationError{code, temporary, status}
	}
	ip, err := netip.ParseAddr(payload.IPAddress)
	if err != nil || !ip.Is4() {
		return bad("REGISTRATION_IPV4_INVALID", false, 0)
	}
	data, _ := json.Marshal(payload)
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(data))
	if err != nil {
		return bad("REGISTRATION_URL_INVALID", false, 0)
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Accept", "application/json")
	response, err := r.Doer.Do(request)
	if err != nil {
		if response != nil && response.Body != nil {
			response.Body.Close()
		}
		var verification *tls.CertificateVerificationError
		if errors.As(err, &verification) {
			return bad("REGISTRATION_TLS_VERIFY_FAILED", false, 0)
		}
		return bad("REGISTRATION_NETWORK_ERROR", true, 0)
	}
	if response == nil || response.Body == nil {
		return bad("REGISTRATION_RESPONSE_INVALID", false, 0)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		io.Copy(io.Discard, io.LimitReader(response.Body, maxResponseBytes))
		temporary := response.StatusCode >= 500 || response.StatusCode == 408 || response.StatusCode == 429
		return bad(fmt.Sprintf("REGISTRATION_HTTP_%d", response.StatusCode), temporary, response.StatusCode)
	}
	kind, _, err := mime.ParseMediaType(response.Header.Get("Content-Type"))
	if err != nil || kind != "application/json" {
		return bad("REGISTRATION_CONTENT_TYPE_INVALID", false, 200)
	}
	body, err := io.ReadAll(io.LimitReader(response.Body, maxResponseBytes+1))
	if err != nil {
		return bad("REGISTRATION_READ_FAILED", true, 200)
	}
	if len(body) > maxResponseBytes {
		return bad("REGISTRATION_RESPONSE_TOO_LARGE", false, 200)
	}
	decoder := json.NewDecoder(bytes.NewReader(body))
	var node *Node
	if decoder.Decode(&node) != nil || node == nil {
		return bad("REGISTRATION_JSON_INVALID", false, 200)
	}
	var extra any
	if decoder.Decode(&extra) != io.EOF {
		return bad("REGISTRATION_JSON_INVALID", false, 200)
	}
	if node.NodeID != payload.NodeID || node.FirmwareVersion != payload.FirmwareVersion || node.IP != payload.IPAddress || node.LogicalSegment != payload.LogicalSegment || node.NodeType != "ORANGE_PI" || node.Architecture != payload.Architecture || node.Status != "ACTIVE" {
		return bad("REGISTRATION_RESPONSE_MISMATCH", false, 200)
	}
	if node.Capabilities == nil || !slices.Equal(node.Capabilities, payload.Capabilities) {
		return bad("REGISTRATION_CAPABILITIES_MISMATCH", false, 200)
	}
	if _, err := time.Parse(time.RFC3339Nano, node.RegisteredAt); err != nil {
		return bad("REGISTRATION_TIMESTAMP_INVALID", false, 200)
	}
	if _, err := time.Parse(time.RFC3339Nano, node.LastActivityAt); err != nil {
		return bad("REGISTRATION_TIMESTAMP_INVALID", false, 200)
	}
	return *node, nil
}
