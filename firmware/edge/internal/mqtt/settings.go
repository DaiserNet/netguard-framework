// Package mqtt provides MQTT 5 transport only; it does not execute commands.
package mqtt

import (
	"bytes"
	"crypto/tls"
	"crypto/x509"
	"errors"
	"io"
	"net/url"
	"os"
	"runtime"

	"netguard/edge/internal/config"
)

const MaxPayloadBytes = 16 * 1024

type Topics struct {
	Command     string
	ProbeResult string
	Heartbeat   string
	Publish     []string
}

func NodeTopics(c config.MQTTConfig) Topics {
	base := "netguard/nodes/" + c.NodeID + "/"
	if c.Profile == "lite" {
		base = "netguard/v1/nodes/" + c.NodeID + "/"
		return Topics{Command: base + "commands", ProbeResult: base + "results", Heartbeat: base + "heartbeat", Publish: []string{base + "register", base + "heartbeat", base + "events", base + "results"}}
	}
	return Topics{Command: base + "command", Heartbeat: base + "heartbeat", Publish: []string{base + "telemetry", base + "result", base + "error", base + "heartbeat", base + "register"}}
}

func readFile(path string, limit int64, private bool) ([]byte, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, errors.New("MQTT_FILE_UNREADABLE")
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil || !info.Mode().IsRegular() {
		return nil, errors.New("MQTT_FILE_NOT_REGULAR")
	}
	if private && runtime.GOOS != "windows" && info.Mode().Perm()&0077 != 0 {
		return nil, errors.New("MQTT_PRIVATE_FILE_PERMISSIONS_REQUIRE_0600")
	}
	data, err := io.ReadAll(io.LimitReader(f, limit+1))
	if err != nil || int64(len(data)) > limit {
		return nil, errors.New("MQTT_FILE_READ_OR_SIZE_ERROR")
	}
	return data, nil
}

func prepare(c config.MQTTConfig) (*url.URL, *tls.Config, []byte, error) {
	if err := c.Validate(); err != nil {
		return nil, nil, nil, err
	}
	if !c.Enabled {
		return nil, nil, nil, errors.New("MQTT_DISABLED")
	}
	ca, err := readFile(c.CAFile, 256*1024, false)
	if err != nil {
		return nil, nil, nil, err
	}
	roots := x509.NewCertPool()
	if !roots.AppendCertsFromPEM(ca) {
		return nil, nil, nil, errors.New("MQTT_CA_INVALID")
	}
	u, _ := url.Parse(c.BrokerURL)
	tlsConfig := &tls.Config{MinVersion: tls.VersionTLS12, RootCAs: roots, ServerName: u.Hostname()}
	if c.ClientCertFile != "" {
		cert, err := readFile(c.ClientCertFile, 256*1024, false)
		if err != nil {
			return nil, nil, nil, err
		}
		key, err := readFile(c.ClientKeyFile, 64*1024, true)
		if err != nil {
			return nil, nil, nil, err
		}
		pair, err := tls.X509KeyPair(cert, key)
		if err != nil {
			return nil, nil, nil, errors.New("MQTT_CLIENT_CERT_OR_KEY_INVALID")
		}
		leaf, err := x509.ParseCertificate(pair.Certificate[0])
		if err != nil {
			return nil, nil, nil, errors.New("MQTT_CLIENT_CERT_OR_KEY_INVALID")
		}
		if c.Profile == "backend" && leaf.Subject.CommonName != c.NodeID {
			return nil, nil, nil, errors.New("MQTT_CLIENT_CERT_IDENTITY_MISMATCH")
		}
		tlsConfig.Certificates = []tls.Certificate{pair}
	}
	password, err := readFile(c.PasswordFile, 1024, true)
	if err != nil {
		return nil, nil, nil, err
	}
	password = bytes.TrimRight(password, "\r\n")
	if len(password) == 0 || bytes.ContainsAny(password, "\x00\r\n") {
		return nil, nil, nil, errors.New("MQTT_PASSWORD_FILE_INVALID")
	}
	return u, tlsConfig, password, nil
}

// CheckFiles validates local TLS/secret material without opening a socket.
func CheckFiles(c config.MQTTConfig) error { _, _, _, err := prepare(c); return err }
