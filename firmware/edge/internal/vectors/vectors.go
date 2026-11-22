// Package vectors implements bounded observations; verdicts belong to Backend.
package vectors

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"runtime"
	"strconv"
	"syscall"
	"time"

	"netguard/edge/internal/commands"
)

type Result struct {
	LocalCapture   *LocalCapture  `json:"-"`
	ExecutionID    string         `json:"executionId"`
	NodeID         string         `json:"nodeId"`
	TargetID       string         `json:"targetId"`
	Timestamp      string         `json:"timestamp"`
	Status         string         `json:"status"`
	ObservedResult string         `json:"observedResult,omitempty"`
	DurationMS     int64          `json:"durationMs"`
	Error          string         `json:"error,omitempty"`
	Metrics        map[string]any `json:"metrics"`
}

// LocalCapture is attached only after the capture file has been finalized.
// It never enters a MQTT payload.
type LocalCapture struct {
	Path string
	Size int64
}
type PortObservation struct {
	Port          int    `json:"port"`
	Status        string `json:"status"`
	DurationMS    int64  `json:"durationMs"`
	Error         string `json:"error,omitempty"`
	RawDiagnostic string `json:"rawDiagnostic"`
}
type DialFunc func(context.Context, string, string) (net.Conn, error)
type Runner struct {
	Roots *x509.CertPool
	Dial  DialFunc
}

func New(caFile string) (*Runner, error) {
	r := &Runner{Dial: (&net.Dialer{}).DialContext}
	if caFile != "" {
		f, err := os.Open(caFile)
		if err != nil {
			return nil, errors.New("VECTOR_CA_UNREADABLE")
		}
		defer f.Close()
		info, err := f.Stat()
		if err != nil || !info.Mode().IsRegular() {
			return nil, errors.New("VECTOR_CA_NOT_REGULAR")
		}
		data, err := io.ReadAll(io.LimitReader(f, 256*1024+1))
		if err != nil || len(data) > 256*1024 {
			return nil, errors.New("VECTOR_CA_INVALID")
		}
		r.Roots = x509.NewCertPool()
		if !r.Roots.AppendCertsFromPEM(data) {
			return nil, errors.New("VECTOR_CA_INVALID")
		}
	}
	return r, nil
}

func (r *Runner) Execute(parent context.Context, c commands.Command) Result {
	start := time.Now()
	ctx, cancel := context.WithTimeout(parent, time.Duration(c.Parameters.TimeoutMS)*time.Millisecond)
	defer cancel()
	result := Result{ExecutionID: c.ExecutionID, NodeID: c.NodeID, TargetID: c.TargetID, Status: "SUCCESS", Metrics: map[string]any{}}
	switch commands.Canonical(c.Vector) {
	case "TCP_CONNECT":
		o := r.tcp(ctx, c.TargetIP, c.Ports()[0])
		result.Status = wireStatus(o.Status)
		result.Error = o.Error
		result.Metrics["rawDiagnostic"] = o.RawDiagnostic
		result.Metrics["rttMs"] = o.DurationMS
		if o.Status == "OPEN" {
			result.ObservedResult = "ALLOWED"
		}
	case "TCP_PORT_CHECK", "LIMITED_RECON":
		observations := []PortObservation{}
		open := []int{}
		closed := []int{}
		filtered := []int{}
		for _, port := range c.Ports() {
			// Every requested port has an observation, even when a prior attempt
			// consumed the command's total deadline. tcp never dials a canceled ctx.
			o := r.tcp(ctx, c.TargetIP, port)
			observations = append(observations, o)
			switch o.Status {
			case "OPEN":
				open = append(open, port)
			case "CLOSED":
				closed = append(closed, port)
			case "FILTERED":
				filtered = append(filtered, port)
			}
		}
		result.Metrics["portObservations"] = observations
		result.Metrics["openPorts"] = open
		result.Metrics["closedPorts"] = closed
		result.Metrics["filteredPorts"] = filtered
		if ctx.Err() != nil {
			result.Status, result.Error = diagnose(ctx.Err())
		}
	case "DNS_CHECK":
		r.dns(ctx, c, &result)
	case "TLS_CHECK":
		r.tls(ctx, c, &result)
	default:
		result.Status = "ERROR"
		result.Error = "UNSUPPORTED_VECTOR"
	}
	if result.Status == "UNREACHABLE" {
		result.ObservedResult = "UNREACHABLE"
	}
	result.DurationMS = time.Since(start).Milliseconds()
	result.Timestamp = time.Now().UTC().Format(time.RFC3339Nano)
	return result
}

func diagnose(err error) (string, string) {
	if err == nil {
		return "SUCCESS", "SYN_ACK"
	}
	var timeout net.Error
	switch {
	case errors.Is(err, context.Canceled):
		return "ERROR", "CANCELED"
	case errors.Is(err, context.DeadlineExceeded) || (errors.As(err, &timeout) && timeout.Timeout()):
		return "TIMEOUT", "TIMEOUT"
	case errors.Is(err, syscall.ECONNREFUSED) || (runtime.GOOS == "windows" && errors.Is(err, syscall.Errno(10061))):
		return "REFUSED", "TCP_RST"
	case errors.Is(err, syscall.ENETUNREACH) || errors.Is(err, syscall.EHOSTUNREACH) || (runtime.GOOS == "windows" && (errors.Is(err, syscall.Errno(10051)) || errors.Is(err, syscall.Errno(10065)))):
		return "UNREACHABLE", "NO_ROUTE"
	default:
		return "ERROR", "NETWORK_ERROR"
	}
}
func wireStatus(s string) string {
	switch s {
	case "OPEN":
		return "SUCCESS"
	case "CLOSED":
		return "REFUSED"
	case "FILTERED":
		return "TIMEOUT"
	}
	return s
}
func (r *Runner) tcp(ctx context.Context, ip string, port int) PortObservation {
	start := time.Now()
	o := PortObservation{Port: port}
	err := ctx.Err()
	if err != nil {
		o.Status = "ERROR"
		o.Error = "DEADLINE_BEFORE_ATTEMPT"
		if errors.Is(err, context.Canceled) {
			o.Error = "CANCELED"
		}
		o.RawDiagnostic = o.Error
		return o
	}
	if err == nil {
		var conn net.Conn
		conn, err = r.Dial(ctx, "tcp", net.JoinHostPort(ip, strconv.Itoa(port)))
		if conn != nil {
			conn.Close()
		}
	}
	status, code := diagnose(err)
	o.Status = status
	o.RawDiagnostic = code
	o.DurationMS = time.Since(start).Milliseconds()
	switch status {
	case "SUCCESS":
		o.Status = "OPEN"
	case "REFUSED":
		o.Status = "CLOSED"
	case "TIMEOUT":
		o.Status = "FILTERED"
	}
	if err != nil {
		o.Error = code
	}
	return o
}

func (r *Runner) tls(ctx context.Context, c commands.Command, result *Result) {
	details := map[string]any{"hostname": c.Parameters.TLSHostname, "port": *c.Port, "handshakeSuccessful": false}
	result.Metrics["tlsDetails"] = details
	if ctx.Err() != nil {
		result.Status, result.Error = diagnose(ctx.Err())
		return
	}
	raw, err := r.Dial(ctx, "tcp", net.JoinHostPort(c.TargetIP, strconv.Itoa(*c.Port)))
	if err != nil {
		result.Status, result.Error = diagnose(err)
		return
	}
	defer raw.Close()
	conn := tls.Client(raw, &tls.Config{MinVersion: tls.VersionTLS12, RootCAs: r.Roots, ServerName: c.Parameters.TLSHostname})
	err = conn.HandshakeContext(ctx)
	state := conn.ConnectionState()
	details["tlsVersion"] = tls.VersionName(state.Version)
	if state.CipherSuite != 0 {
		details["cipherSuite"] = tls.CipherSuiteName(state.CipherSuite)
	}
	certs := state.PeerCertificates
	var verification *tls.CertificateVerificationError
	if errors.As(err, &verification) {
		certs = verification.UnverifiedCertificates
	}
	if len(certs) > 0 {
		cert := certs[0]
		details["peerCertificateSubject"] = boundedText(cert.Subject.String())
		details["peerCertificateIssuer"] = boundedText(cert.Issuer.String())
		details["validUntil"] = cert.NotAfter.UTC().Format(time.RFC3339)
		details["validFrom"] = cert.NotBefore.UTC().Format(time.RFC3339)
	}
	if err == nil {
		details["handshakeSuccessful"] = true
		details["certificateValid"] = true
		result.ObservedResult = "ALLOWED"
		return
	}
	if verification != nil {
		code := "TLS_CERTIFICATE_INVALID"
		var unknown x509.UnknownAuthorityError
		var host x509.HostnameError
		var invalid x509.CertificateInvalidError
		switch {
		case errors.As(err, &unknown):
			code = "TLS_UNTRUSTED_CA"
		case errors.As(err, &host):
			code = "TLS_HOSTNAME_MISMATCH"
		case errors.As(err, &invalid):
			if invalid.Reason == x509.Expired {
				code = "TLS_CERTIFICATE_EXPIRED_OR_NOT_YET_VALID"
			}
		}
		// The measurement completed and observed a certificate rejection. Keep
		// status SUCCESS with handshakeSuccessful=false, allowing Backend to
		// evaluate the expected TLS policy rather than classifying an agent fault.
		details["certificateValid"] = false
		details["validationError"] = code
		result.Status = "SUCCESS"
		result.Error = code
	} else {
		result.Status, result.Error = diagnose(err)
		if result.Error == "NETWORK_ERROR" {
			result.Error = "TLS_HANDSHAKE_FAILED"
		}
		details["error"] = result.Error
	}
}

func boundedText(text string) string {
	runes := []rune(text)
	if len(runes) > 512 {
		return string(runes[:512]) + "..."
	}
	return text
}

func Address(c commands.Command) string {
	return net.JoinHostPort(c.TargetIP, fmt.Sprint(c.Ports()[0]))
}
