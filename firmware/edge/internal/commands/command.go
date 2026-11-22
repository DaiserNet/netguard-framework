// Package commands validates the Edge contract and enforces a local, approved
// inventory before any vector can open a socket.
package commands

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"net/netip"
	"os"
	"reflect"
	"regexp"
	"slices"
	"strings"
	"time"
)

const ContractVersion = "1.0.0"
const MaxPayloadBytes = 16 * 1024

var uuid = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)
var nodeID = regexp.MustCompile(`^[a-zA-Z0-9_-]{3,50}$`)
var hostnameLabel = regexp.MustCompile(`^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$`)

func validHostname(name string) bool {
	name = strings.TrimSuffix(name, ".")
	if len(name) == 0 || len(name) > 253 {
		return false
	}
	for _, label := range strings.Split(name, ".") {
		if !hostnameLabel.MatchString(label) {
			return false
		}
	}
	return true
}

type DNSQuery struct {
	Domain     string `json:"domain"`
	RecordType string `json:"recordType,omitempty"`
}
type Parameters struct {
	TimeoutMS         int       `json:"timeoutMs"`
	CommandID         string    `json:"commandId"`
	ContractVersion   string    `json:"contractVersion"`
	ExpiresAt         string    `json:"expiresAt"`
	Ports             []int     `json:"ports,omitempty"`
	DNSQuery          *DNSQuery `json:"dnsQuery,omitempty"`
	DNSServer         string    `json:"dnsServer,omitempty"`
	TLSHostname       string    `json:"tlsHostname,omitempty"`
	VerifyCertificate *bool     `json:"verifyCertificate,omitempty"`
}
type Command struct {
	Command     string     `json:"command"`
	ExecutionID string     `json:"executionId"`
	TestCaseID  string     `json:"testCaseId"`
	AuditID     string     `json:"auditId"`
	NodeID      string     `json:"nodeId"`
	Vector      string     `json:"vector"`
	TargetID    string     `json:"targetId"`
	TargetIP    string     `json:"targetIp"`
	Protocol    string     `json:"protocol"`
	Port        *int       `json:"port"`
	Parameters  Parameters `json:"parameters"`
	Timestamp   string     `json:"timestamp"`
}
type Target struct {
	ID           string   `json:"id"`
	IP           string   `json:"ip"`
	Ports        []int    `json:"ports"`
	Vectors      []string `json:"vectors"`
	TLSHostnames []string `json:"tlsHostnames,omitempty"`
}
type Policy struct {
	Targets []Target `json:"targets"`
}

func Capabilities() []string {
	return []string{"TCP_CONNECT", "TCP_PORT_CHECK", "LIMITED_RECON", "DNS_CHECK", "TLS_CHECK"}
}
func Canonical(vector string) string {
	switch vector {
	case "CONNECTIVITY":
		return "TCP_CONNECT"
	case "RECONNAISSANCE":
		return "LIMITED_RECON"
	case "TLS_AUDIT":
		return "TLS_CHECK"
	}
	return vector
}

// DecodeStrict rejects duplicate keys recursively, unknown fields, nulls and
// trailing data. No values from a rejected payload are interpolated into errors.
func DecodeStrict(data []byte, out any) error {
	d := json.NewDecoder(bytes.NewReader(data))
	var scan func(string) error
	scan = func(path string) error {
		t, err := d.Token()
		if err != nil {
			return err
		}
		if t == nil {
			if path == "/port" {
				return nil
			}
			return errors.New("null")
		}
		if delim, ok := t.(json.Delim); ok {
			switch delim {
			case '{':
				seen := map[string]bool{}
				for d.More() {
					k, e := d.Token()
					if e != nil {
						return e
					}
					key, ok := k.(string)
					if !ok || seen[key] {
						return errors.New("duplicate key")
					}
					seen[key] = true
					if e = scan(path + "/" + key); e != nil {
						return e
					}
				}
			case '[':
				for d.More() {
					if err := scan(path + "/[]"); err != nil {
						return err
					}
				}
			default:
				return errors.New("delimiter")
			}
			_, err = d.Token()
			return err
		}
		return nil
	}
	// port:null is allowed by the shared command contract, unlike other nulls.
	if err := scan(""); err != nil {
		return errors.New("INVALID_JSON")
	}
	if _, err := d.Token(); err != io.EOF {
		return errors.New("INVALID_JSON")
	}
	if !exactFields(data, reflect.TypeOf(out)) {
		return errors.New("INVALID_COMMAND_FIELDS")
	}
	d = json.NewDecoder(bytes.NewReader(data))
	d.DisallowUnknownFields()
	if d.Decode(out) != nil {
		return errors.New("INVALID_COMMAND_FIELDS")
	}
	return nil
}

// encoding/json matches struct fields case-insensitively, even with
// DisallowUnknownFields. Match literal JSON tags first, including nested structs.
func exactFields(data []byte, typ reflect.Type) bool {
	for typ.Kind() == reflect.Pointer {
		typ = typ.Elem()
	}
	switch typ.Kind() {
	case reflect.Struct:
		var fields map[string]json.RawMessage
		if json.Unmarshal(data, &fields) != nil {
			return false
		}
		allowed := map[string]reflect.Type{}
		for i := 0; i < typ.NumField(); i++ {
			field := typ.Field(i)
			name := strings.Split(field.Tag.Get("json"), ",")[0]
			if name != "" && name != "-" {
				allowed[name] = field.Type
			}
		}
		for key, value := range fields {
			field, ok := allowed[key]
			if !ok || !exactFields(value, field) {
				return false
			}
		}
	case reflect.Slice, reflect.Array:
		var values []json.RawMessage
		if json.Unmarshal(data, &values) != nil {
			return false
		}
		for _, value := range values {
			if !exactFields(value, typ.Elem()) {
				return false
			}
		}
	}
	return true
}

func LoadPolicy(path string) (Policy, error) {
	var p Policy
	f, err := os.Open(path)
	if err != nil {
		return p, errors.New("POLICY_UNREADABLE")
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil || !info.Mode().IsRegular() {
		return p, errors.New("POLICY_NOT_REGULAR")
	}
	b, err := io.ReadAll(io.LimitReader(f, 256*1024+1))
	if err != nil || len(b) > 256*1024 {
		return p, errors.New("POLICY_TOO_LARGE")
	}
	if DecodeStrict(b, &p) != nil || len(p.Targets) == 0 || len(p.Targets) > 256 {
		return p, errors.New("POLICY_INVALID")
	}
	ids := map[string]bool{}
	for _, t := range p.Targets {
		ip, err := netip.ParseAddr(t.IP)
		if t.ID == "" || len(t.ID) > 100 || ids[t.ID] || err != nil || !AllowedTargetIPv4(ip) || len(t.Ports) == 0 || len(t.Ports) > 64 || len(t.Vectors) == 0 {
			return p, errors.New("POLICY_TARGET_INVALID")
		}
		ids[t.ID] = true
		for _, port := range t.Ports {
			if port < 1 || port > 65535 {
				return p, errors.New("POLICY_PORT_INVALID")
			}
		}
		for _, v := range t.Vectors {
			if !slices.Contains(Capabilities(), Canonical(v)) {
				return p, errors.New("POLICY_VECTOR_INVALID")
			}
		}
		for _, h := range t.TLSHostnames {
			if !validHostname(h) {
				return p, errors.New("POLICY_HOSTNAME_INVALID")
			}
		}
	}
	return p, nil
}

func Parse(data []byte) (Command, error) {
	var c Command
	if len(data) == 0 || len(data) > MaxPayloadBytes {
		return c, errors.New("COMMAND_SIZE_INVALID")
	}
	// Keep strict validation for null values but permit the contract's port:null.
	if err := DecodeStrictCommand(data, &c); err != nil {
		return c, err
	}
	return c, nil
}

func (p Policy) Validate(c Command, localNode string, now time.Time) error {
	bad := func(code string) error { return errors.New(code) }
	if c.NodeID != localNode || !nodeID.MatchString(c.NodeID) {
		return bad("WRONG_NODE")
	}
	if c.Command != "RUN_AUDIT" || !uuid.MatchString(c.ExecutionID) || !uuid.MatchString(c.TestCaseID) || !uuid.MatchString(c.Parameters.CommandID) || strings.TrimSpace(c.AuditID) == "" || len(c.AuditID) > 100 {
		return bad("INVALID_IDENTIFIERS")
	}
	if c.Parameters.ContractVersion != ContractVersion {
		return bad("UNSUPPORTED_CONTRACT")
	}
	issued, err := time.Parse(time.RFC3339Nano, c.Timestamp)
	if err != nil || issued.After(now.Add(5*time.Second)) {
		return bad("INVALID_TIMESTAMP")
	}
	expires, err := time.Parse(time.RFC3339Nano, c.Parameters.ExpiresAt)
	if err != nil || !expires.After(now) || !expires.After(issued) || expires.Sub(issued) > time.Minute {
		return bad("COMMAND_EXPIRED")
	}
	v := Canonical(c.Vector)
	limit := 30000
	protocol := "TCP"
	switch v {
	case "LIMITED_RECON":
		limit = 60000
	case "DNS_CHECK":
		limit = 15000
		protocol = "DNS"
	case "TLS_CHECK":
		protocol = "TLS"
	case "TCP_CONNECT", "TCP_PORT_CHECK":
	default:
		return bad("UNSUPPORTED_VECTOR")
	}
	if c.Protocol != protocol || c.Parameters.TimeoutMS < 100 || c.Parameters.TimeoutMS > limit {
		return bad("INVALID_LIMITS")
	}
	var target *Target
	for i := range p.Targets {
		if p.Targets[i].ID == c.TargetID && p.Targets[i].IP == c.TargetIP {
			target = &p.Targets[i]
			break
		}
	}
	if target == nil {
		return bad("TARGET_NOT_AUTHORIZED")
	}
	authorized := false
	for _, allowed := range target.Vectors {
		if Canonical(allowed) == v {
			authorized = true
		}
	}
	if !authorized {
		return bad("VECTOR_NOT_AUTHORIZED")
	}
	if v == "LIMITED_RECON" && len(c.Parameters.Ports) == 0 {
		return bad("INVALID_PORTS")
	}
	ports := c.Ports()
	if len(ports) == 0 || len(ports) > 64 {
		return bad("INVALID_PORTS")
	}
	seen := map[int]bool{}
	for _, port := range ports {
		if port < 1 || port > 65535 || seen[port] || !slices.Contains(target.Ports, port) {
			return bad("PORT_NOT_AUTHORIZED")
		}
		seen[port] = true
	}
	// Backend can retain the case's default top-level port on a multi-port
	// command. parameters.ports is the actual list to authorize and execute.
	if c.Port != nil && (*c.Port < 1 || *c.Port > 65535) {
		return bad("INVALID_PORTS")
	}
	if v == "TCP_CONNECT" || v == "TLS_CHECK" {
		if c.Port == nil || len(c.Parameters.Ports) > 0 {
			return bad("INVALID_PORTS")
		}
	}
	if v == "DNS_CHECK" {
		q := c.Parameters.DNSQuery
		if q == nil || !validHostname(q.Domain) || (q.RecordType != "" && q.RecordType != "A") {
			return bad("INVALID_DNS_QUERY")
		}
		serverAuthorized := c.Parameters.DNSServer == "" || c.Parameters.DNSServer == c.TargetIP || c.Parameters.DNSServer == c.TargetID
		// main preserves a DNS asset selector even when targetIp is already
		// resolved. Accept that alias only if the local inventory authorizes the
		// same address, DNS capability and requested port under that asset ID.
		for _, resolver := range p.Targets {
			if resolver.ID != c.Parameters.DNSServer || resolver.IP != c.TargetIP {
				continue
			}
			for _, allowed := range resolver.Vectors {
				if Canonical(allowed) == "DNS_CHECK" && slices.Contains(resolver.Ports, ports[0]) {
					serverAuthorized = true
				}
			}
		}
		if len(c.Parameters.Ports) > 0 || !serverAuthorized {
			return bad("DNS_SERVER_NOT_AUTHORIZED")
		}
	} else if c.Parameters.DNSQuery != nil || c.Parameters.DNSServer != "" {
		return bad("UNEXPECTED_DNS_PARAMETERS")
	}
	if v == "TLS_CHECK" {
		if !validHostname(c.Parameters.TLSHostname) || !slices.Contains(target.TLSHostnames, c.Parameters.TLSHostname) {
			return bad("TLS_HOSTNAME_NOT_AUTHORIZED")
		}
		if c.Parameters.VerifyCertificate != nil && !*c.Parameters.VerifyCertificate {
			return bad("TLS_VERIFICATION_REQUIRED")
		}
	} else if c.Parameters.TLSHostname != "" || c.Parameters.VerifyCertificate != nil {
		return bad("UNEXPECTED_TLS_PARAMETERS")
	}
	return nil
}

func (c Command) Ports() []int {
	if len(c.Parameters.Ports) > 0 {
		return slices.Clone(c.Parameters.Ports)
	}
	if c.Port != nil {
		return []int{*c.Port}
	}
	if Canonical(c.Vector) == "DNS_CHECK" {
		return []int{53}
	}
	return nil
}
func Correlation(data []byte) string {
	var c struct {
		ExecutionID string `json:"executionId"`
	}
	if len(data) <= MaxPayloadBytes && json.Unmarshal(data, &c) == nil && uuid.MatchString(c.ExecutionID) {
		return c.ExecutionID
	}
	return ""
}

func DecodeStrictCommand(data []byte, c *Command) error {
	// Preserve all keys for duplicate-key checking; substitute only port:null via
	// a token-aware strict decoder, rather than rewriting arbitrary JSON bytes.
	return DecodeStrict(data, c)
}
