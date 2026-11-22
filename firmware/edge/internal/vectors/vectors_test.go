package vectors

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/binary"
	"encoding/pem"
	"io"
	"math/big"
	"net"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"syscall"
	"testing"
	"time"

	"golang.org/x/net/dns/dnsmessage"
	"netguard/edge/internal/commands"
)

func vectorCommand(vector string, port int) commands.Command {
	return commands.Command{ExecutionID: "11111111-1111-4111-8111-111111111111", NodeID: "edge-test", TargetID: "debian", TargetIP: "127.0.0.1", Vector: vector, Port: &port, Parameters: commands.Parameters{TimeoutMS: 500, TLSHostname: "debian.netguard.local", DNSQuery: &commands.DNSQuery{Domain: "app.netguard.local", RecordType: "A"}}}
}

func tcpServer(t *testing.T) int {
	t.Helper()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	done := make(chan struct{})
	go func() {
		defer close(done)
		for {
			conn, err := listener.Accept()
			if err != nil {
				return
			}
			conn.Close()
		}
	}()
	t.Cleanup(func() { listener.Close(); <-done })
	return listener.Addr().(*net.TCPAddr).Port
}

func TestTCPRealOpenClosedAndRecon(t *testing.T) {
	open := tcpServer(t)
	closedListener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	closed := closedListener.Addr().(*net.TCPAddr).Port
	closedListener.Close()
	r, _ := New("")
	for _, tc := range []struct {
		port   int
		status string
	}{{open, "SUCCESS"}, {closed, "REFUSED"}} {
		got := r.Execute(context.Background(), vectorCommand("TCP_CONNECT", tc.port))
		if got.Status != tc.status {
			t.Fatalf("%d: %+v", tc.port, got)
		}
		if got.Status == "SUCCESS" && got.ObservedResult != "ALLOWED" {
			t.Fatal(got)
		}
		if got.Status == "REFUSED" && got.ObservedResult == "BLOCKED" {
			t.Fatal("RST presented as firewall proof")
		}
	}
	c := vectorCommand("LIMITED_RECON", open)
	c.Parameters.Ports = []int{open, closed}
	got := r.Execute(context.Background(), c)
	obs := got.Metrics["portObservations"].([]PortObservation)
	if len(obs) != 2 || obs[0].Status != "OPEN" || obs[1].Status != "CLOSED" || obs[1].Error != "TCP_RST" {
		t.Fatal(obs)
	}
}

func TestTCPTimeoutRouteCancellationAndNoLeakedSocket(t *testing.T) {
	var peer net.Conn
	r := &Runner{Dial: func(context.Context, string, string) (net.Conn, error) { a, b := net.Pipe(); peer = b; return a, nil }}
	got := r.Execute(context.Background(), vectorCommand("TCP_CONNECT", 8080))
	if got.Status != "SUCCESS" {
		t.Fatal(got)
	}
	defer peer.Close()
	peer.SetReadDeadline(time.Now().Add(time.Second))
	var b [1]byte
	if _, err := peer.Read(b[:]); err != io.EOF {
		t.Fatalf("socket not closed: %v", err)
	}
	r.Dial = func(ctx context.Context, _, _ string) (net.Conn, error) { <-ctx.Done(); return nil, ctx.Err() }
	start := time.Now()
	got = r.Execute(context.Background(), vectorCommand("TCP_CONNECT", 8080))
	duration := time.Since(start)
	if got.Status != "TIMEOUT" || duration < 450*time.Millisecond || duration > 2*time.Second || got.ObservedResult == "BLOCKED" {
		t.Fatalf("timeout contract: %+v, %v", got, duration)
	}
	r.Dial = func(context.Context, string, string) (net.Conn, error) {
		return nil, &net.OpError{Op: "dial", Net: "tcp", Err: syscall.ENETUNREACH}
	}
	got = r.Execute(context.Background(), vectorCommand("TCP_CONNECT", 8080))
	if got.Status != "UNREACHABLE" || got.Error != "NO_ROUTE" {
		t.Fatal(got)
	}
	var calls atomic.Int32
	r.Dial = func(context.Context, string, string) (net.Conn, error) {
		calls.Add(1)
		return nil, syscall.ECONNREFUSED
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	got = r.Execute(ctx, vectorCommand("TCP_CONNECT", 8080))
	if calls.Load() != 0 || got.Status != "ERROR" || got.Error != "CANCELED" {
		t.Fatal(got)
	}
}

// A real UDP/TCP DNS fixture bound only to loopback. No system resolver or
// external DNS is involved; TCP fallback uses the same authorized address.
func dnsServer(t *testing.T, rcode dnsmessage.RCode, truncate, badID, silent bool) int {
	t.Helper()
	// TCP and UDP excluded port ranges can differ on Windows/Hyper-V. Ask
	// the UDP allocator first, then reserve that same port for TCP fallback.
	var tcp net.Listener
	var udp *net.UDPConn
	var err error
	for attempt := 0; attempt < 256; attempt++ {
		udp, err = net.ListenUDP("udp", &net.UDPAddr{IP: net.ParseIP("127.0.0.1")})
		if err != nil {
			t.Fatal(err)
		}
		tcp, err = net.Listen("tcp", udp.LocalAddr().String())
		if err == nil {
			break
		}
		udp.Close()
	}
	if err != nil {
		t.Fatal(err)
	}
	port := udp.LocalAddr().(*net.UDPAddr).Port
	answer := func(b []byte, isTCP bool) []byte {
		var query dnsmessage.Message
		if query.Unpack(b) != nil {
			return nil
		}
		id := query.ID
		if badID {
			id++
		}
		response := dnsmessage.Message{Header: dnsmessage.Header{ID: id, Response: true, Authoritative: true, RCode: rcode, Truncated: truncate && !isTCP}, Questions: query.Questions}
		if rcode == dnsmessage.RCodeSuccess {
			response.Answers = []dnsmessage.Resource{{Header: dnsmessage.ResourceHeader{Name: query.Questions[0].Name, Type: dnsmessage.TypeA, Class: dnsmessage.ClassINET, TTL: 60}, Body: &dnsmessage.AResource{A: [4]byte{10, 50, 20, 10}}}}
		}
		packed, _ := response.Pack()
		return packed
	}
	udpDone := make(chan struct{})
	tcpDone := make(chan struct{})
	go func() {
		defer close(udpDone)
		buf := make([]byte, 65535)
		for {
			n, addr, err := udp.ReadFromUDP(buf)
			if err != nil {
				return
			}
			if !silent {
				udp.WriteToUDP(answer(buf[:n], false), addr)
			}
		}
	}()
	go func() {
		defer close(tcpDone)
		for {
			conn, err := tcp.Accept()
			if err != nil {
				return
			}
			conn.SetDeadline(time.Now().Add(time.Second))
			var size [2]byte
			if _, err = io.ReadFull(conn, size[:]); err == nil {
				b := make([]byte, int(binary.BigEndian.Uint16(size[:])))
				if _, err = io.ReadFull(conn, b); err == nil {
					response := answer(b, true)
					binary.BigEndian.PutUint16(size[:], uint16(len(response)))
					conn.Write(append(size[:], response...))
				}
			}
			conn.Close()
		}
	}()
	t.Cleanup(func() { udp.Close(); tcp.Close(); <-udpDone; <-tcpDone })
	return port
}

func TestDNSRealAnswersNXDOMAINFallbackAndInvalidResponse(t *testing.T) {
	for _, tc := range []struct {
		name          string
		rcode         dnsmessage.RCode
		truncate, bad bool
		status, code  string
	}{
		{"valid", dnsmessage.RCodeSuccess, false, false, "SUCCESS", "NOERROR"},
		{"NXDOMAIN", dnsmessage.RCodeNameError, false, false, "SUCCESS", "NXDOMAIN"},
		{"TCP fallback", dnsmessage.RCodeSuccess, true, false, "SUCCESS", "NOERROR"},
		{"wrong transaction", dnsmessage.RCodeSuccess, false, true, "ERROR", ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			port := dnsServer(t, tc.rcode, tc.truncate, tc.bad, false)
			r, _ := New("")
			got := r.Execute(context.Background(), vectorCommand("DNS_CHECK", port))
			if got.Status != tc.status {
				t.Fatalf("%+v", got)
			}
			details := got.Metrics["dnsDetails"].(map[string]any)
			if tc.code != "" && details["responseCode"] != tc.code {
				t.Fatal(details)
			}
			if tc.code == "NOERROR" {
				ips := details["resolvedIps"].([]string)
				if len(ips) != 1 || ips[0] != "10.50.20.10" {
					t.Fatal(details)
				}
			}
			if tc.code == "NXDOMAIN" && got.Error != "" {
				t.Fatal("NXDOMAIN treated as execution error")
			}
		})
	}
}

func TestDNSRealTimeoutUnavailableAndCancellation(t *testing.T) {
	port := dnsServer(t, dnsmessage.RCodeSuccess, false, false, true)
	r, _ := New("")
	got := r.Execute(context.Background(), vectorCommand("DNS_CHECK", port))
	if got.Status != "TIMEOUT" {
		t.Fatal(got)
	}
	listener, err := net.ListenUDP("udp", &net.UDPAddr{IP: net.ParseIP("127.0.0.1")})
	if err != nil {
		t.Fatal(err)
	}
	closed := listener.LocalAddr().(*net.UDPAddr).Port
	listener.Close()
	got = r.Execute(context.Background(), vectorCommand("DNS_CHECK", closed))
	// A closed UDP port may produce ICMP refusal or no socket notification
	// (notably on Windows). Preserve the observed refusal/timeout in either case.
	if got.Status != "REFUSED" && got.Status != "TIMEOUT" {
		t.Fatal(got)
	}
	if got.ObservedResult == "BLOCKED" || got.Metrics["dnsDetails"].(map[string]any)["responseCode"] != nil {
		t.Fatal("unanswered DNS query claimed a policy verdict or DNS response", got)
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan Result, 1)
	go func() { done <- r.Execute(ctx, vectorCommand("DNS_CHECK", port)) }()
	time.Sleep(10 * time.Millisecond)
	cancel()
	select {
	case got = <-done:
		if got.Error != "CANCELED" {
			t.Fatal(got)
		}
	case <-time.After(time.Second):
		t.Fatal("DNS cancellation did not close socket")
	}
}

func certificate(t *testing.T, template, parent *x509.Certificate, parentKey *ecdsa.PrivateKey) ([]byte, []byte, *ecdsa.PrivateKey) {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	if parent == nil {
		parent = template
		parentKey = key
	}
	der, err := x509.CreateCertificate(rand.Reader, template, parent, &key.PublicKey, parentKey)
	if err != nil {
		t.Fatal(err)
	}
	keyDER, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		t.Fatal(err)
	}
	return pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}), pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: keyDER}), key
}

func tlsServer(t *testing.T, expired bool) (int, string) {
	t.Helper()
	now := time.Now()
	ca := &x509.Certificate{SerialNumber: big.NewInt(1), Subject: pkix.Name{CommonName: "Edge test CA"}, NotBefore: now.Add(-time.Hour), NotAfter: now.Add(time.Hour), IsCA: true, BasicConstraintsValid: true, KeyUsage: x509.KeyUsageCertSign | x509.KeyUsageDigitalSignature}
	caPEM, _, key := certificate(t, ca, nil, nil)
	server := &x509.Certificate{SerialNumber: big.NewInt(2), Subject: pkix.Name{CommonName: "debian.netguard.local"}, DNSNames: []string{"debian.netguard.local"}, NotBefore: now.Add(-time.Hour), NotAfter: now.Add(time.Hour), KeyUsage: x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}}
	if expired {
		server.NotBefore = now.Add(-2 * time.Hour)
		server.NotAfter = now.Add(-time.Hour)
	}
	certPEM, keyPEM, _ := certificate(t, server, ca, key)
	pair, err := tls.X509KeyPair(certPEM, keyPEM)
	if err != nil {
		t.Fatal(err)
	}
	listener, err := tls.Listen("tcp", "127.0.0.1:0", &tls.Config{MinVersion: tls.VersionTLS12, Certificates: []tls.Certificate{pair}})
	if err != nil {
		t.Fatal(err)
	}
	done := make(chan struct{})
	go func() {
		defer close(done)
		for {
			conn, err := listener.Accept()
			if err != nil {
				return
			}
			conn.SetDeadline(time.Now().Add(2 * time.Second))
			_ = conn.(*tls.Conn).Handshake()
			conn.Close()
		}
	}()
	t.Cleanup(func() { listener.Close(); <-done })
	path := filepath.Join(t.TempDir(), "ca.pem")
	if err = os.WriteFile(path, caPEM, 0600); err != nil {
		t.Fatal(err)
	}
	return listener.Addr().(*net.TCPAddr).Port, path
}

func TestTLSRealValidUntrustedHostnameExpiredAndNetwork(t *testing.T) {
	for _, tc := range []struct {
		name                        string
		expired, unknown, wrongHost bool
		code                        string
	}{{name: "valid"}, {name: "untrusted", unknown: true, code: "TLS_UNTRUSTED_CA"}, {name: "hostname", wrongHost: true, code: "TLS_HOSTNAME_MISMATCH"}, {name: "expired", expired: true, code: "TLS_CERTIFICATE_EXPIRED_OR_NOT_YET_VALID"}} {
		t.Run(tc.name, func(t *testing.T) {
			port, ca := tlsServer(t, tc.expired)
			r, err := New(ca)
			if err != nil {
				t.Fatal(err)
			}
			if tc.unknown {
				r.Roots = x509.NewCertPool()
			}
			c := vectorCommand("TLS_CHECK", port)
			c.Parameters.TimeoutMS = 2000
			if tc.wrongHost {
				c.Parameters.TLSHostname = "wrong.netguard.local"
			}
			got := r.Execute(context.Background(), c)
			details := got.Metrics["tlsDetails"].(map[string]any)
			if tc.code == "" {
				if got.Status != "SUCCESS" || details["handshakeSuccessful"] != true || details["certificateValid"] != true || details["tlsVersion"] == nil {
					t.Fatal(got)
				}
			} else {
				if details["certificateValid"] != false || details["validationError"] != tc.code || details["handshakeSuccessful"] != false {
					t.Fatal(got)
				}
				if !strings.Contains(got.Error, tc.code) {
					t.Fatal(got)
				}
			}
			if details["peerCertificateIssuer"] == nil || details["validUntil"] == nil {
				t.Fatal("certificate metadata missing")
			}
		})
	}
	r, _ := New("")
	r.Dial = func(context.Context, string, string) (net.Conn, error) { return nil, syscall.EHOSTUNREACH }
	got := r.Execute(context.Background(), vectorCommand("TLS_CHECK", 443))
	if got.Status != "UNREACHABLE" || got.Metrics["tlsDetails"].(map[string]any)["validationError"] != nil {
		t.Fatal("network failure misclassified as certificate error")
	}
}
