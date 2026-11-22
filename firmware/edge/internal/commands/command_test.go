package commands

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func validCommand() Command {
	p := 8080
	now := time.Now().UTC()
	return Command{Command: "RUN_AUDIT", ExecutionID: "11111111-1111-4111-8111-111111111111", TestCaseID: "22222222-2222-4222-8222-222222222222", AuditID: "audit-test", NodeID: "edge-test", Vector: "TCP_CONNECT", TargetID: "debian", TargetIP: "10.50.20.10", Protocol: "TCP", Port: &p, Timestamp: now.Format(time.RFC3339Nano), Parameters: Parameters{TimeoutMS: 500, CommandID: "33333333-3333-4333-8333-333333333333", ContractVersion: ContractVersion, ExpiresAt: now.Add(30 * time.Second).Format(time.RFC3339Nano)}}
}
func testPolicy() Policy {
	return Policy{Targets: []Target{{ID: "debian", IP: "10.50.20.10", Ports: []int{53, 443, 8080}, Vectors: Capabilities(), TLSHostnames: []string{"debian.netguard.local"}}}}
}

func TestValidContractsAndAliases(t *testing.T) {
	for _, v := range []string{"TCP_CONNECT", "CONNECTIVITY", "TCP_PORT_CHECK", "LIMITED_RECON", "RECONNAISSANCE", "DNS_CHECK", "TLS_CHECK", "TLS_AUDIT"} {
		c := validCommand()
		c.Vector = v
		switch Canonical(v) {
		case "TCP_PORT_CHECK", "LIMITED_RECON":
			c.Port = nil
			c.Parameters.Ports = []int{443, 8080}
		case "DNS_CHECK":
			c.Port = nil
			c.Protocol = "DNS"
			c.Parameters.DNSQuery = &DNSQuery{Domain: "debian.netguard.local", RecordType: "A"}
		case "TLS_CHECK":
			port := 443
			c.Port = &port
			c.Protocol = "TLS"
			c.Parameters.TLSHostname = "debian.netguard.local"
		}
		b, _ := json.Marshal(c)
		got, err := Parse(b)
		if err != nil {
			t.Fatalf("%s: %v", v, err)
		}
		if err = testPolicy().Validate(got, "edge-test", time.Now()); err != nil {
			t.Fatalf("%s: %v", v, err)
		}
	}
	c := validCommand()
	c.Vector = "TCP_PORT_CHECK"
	unusedDefault := 80
	c.Port = &unusedDefault
	c.Parameters.Ports = []int{443, 8080}
	if err := testPolicy().Validate(c, "edge-test", time.Now()); err != nil {
		t.Fatal("Backend multi-port default must not override the explicit authorized ports", err)
	}
}

func TestRejectCommandsBeforeTraffic(t *testing.T) {
	tests := []struct {
		name, code string
		mutate     func(*Command)
	}{
		{"wrong node", "WRONG_NODE", func(c *Command) { c.NodeID = "other-node" }},
		{"bad id", "INVALID_IDENTIFIERS", func(c *Command) { c.ExecutionID = "invalid" }},
		{"missing command id", "INVALID_IDENTIFIERS", func(c *Command) { c.Parameters.CommandID = "" }},
		{"version", "UNSUPPORTED_CONTRACT", func(c *Command) { c.Parameters.ContractVersion = "2.0" }},
		{"expired", "COMMAND_EXPIRED", func(c *Command) { c.Parameters.ExpiresAt = time.Now().Add(-time.Second).Format(time.RFC3339Nano) }},
		{"future", "INVALID_TIMESTAMP", func(c *Command) { c.Timestamp = time.Now().Add(time.Hour).Format(time.RFC3339Nano) }},
		{"unsupported", "UNSUPPORTED_VECTOR", func(c *Command) { c.Vector = "PCAP" }},
		{"target", "TARGET_NOT_AUTHORIZED", func(c *Command) { c.TargetIP = "8.8.8.8" }},
		{"inventory mismatch", "TARGET_NOT_AUTHORIZED", func(c *Command) { c.TargetID = "not-in-inventory" }},
		{"port", "PORT_NOT_AUTHORIZED", func(c *Command) { p := 22; c.Port = &p }},
		{"zero timeout", "INVALID_LIMITS", func(c *Command) { c.Parameters.TimeoutMS = 0 }},
		{"timeout ceiling", "INVALID_LIMITS", func(c *Command) { c.Parameters.TimeoutMS = 30001 }},
		{"missing port", "INVALID_PORTS", func(c *Command) { c.Port = nil }},
		{"entire list", "PORT_NOT_AUTHORIZED", func(c *Command) { c.Vector = "LIMITED_RECON"; c.Port = nil; c.Parameters.Ports = []int{8080, 22} }},
		{"duplicate port", "PORT_NOT_AUTHORIZED", func(c *Command) { c.Vector = "LIMITED_RECON"; c.Port = nil; c.Parameters.Ports = []int{8080, 8080} }},
		{"max ports", "INVALID_PORTS", func(c *Command) { c.Vector = "LIMITED_RECON"; c.Port = nil; c.Parameters.Ports = make([]int, 65) }},
		{"DNS external", "DNS_SERVER_NOT_AUTHORIZED", func(c *Command) {
			c.Vector = "DNS_CHECK"
			c.Protocol = "DNS"
			c.Port = nil
			c.Parameters.DNSQuery = &DNSQuery{Domain: "app.local"}
			c.Parameters.DNSServer = "8.8.8.8"
		}},
		{"DNS unsupported type", "INVALID_DNS_QUERY", func(c *Command) {
			c.Vector = "DNS_CHECK"
			c.Protocol = "DNS"
			c.Port = nil
			c.Parameters.DNSQuery = &DNSQuery{Domain: "app.local", RecordType: "MX"}
		}},
		{"TLS no verify", "TLS_VERIFICATION_REQUIRED", func(c *Command) {
			c.Vector = "TLS_CHECK"
			c.Protocol = "TLS"
			c.Parameters.TLSHostname = "debian.netguard.local"
			v := false
			c.Parameters.VerifyCertificate = &v
		}},
		{"TLS unapproved hostname", "TLS_HOSTNAME_NOT_AUTHORIZED", func(c *Command) {
			c.Vector = "TLS_CHECK"
			c.Protocol = "TLS"
			c.Parameters.TLSHostname = "external.example"
		}},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			c := validCommand()
			tc.mutate(&c)
			err := testPolicy().Validate(c, "edge-test", time.Now())
			if err == nil || err.Error() != tc.code {
				t.Fatalf("got %v, want %s", err, tc.code)
			}
		})
	}
	p := testPolicy()
	p.Targets[0].Vectors = []string{"DNS_CHECK"}
	if err := p.Validate(validCommand(), "edge-test", time.Now()); err == nil || err.Error() != "VECTOR_NOT_AUTHORIZED" {
		t.Fatal(err)
	}
}

func TestStrictJSONAndCorrelation(t *testing.T) {
	b, _ := json.Marshal(validCommand())
	for _, data := range []string{"null", "[]", "{} {}", string(b) + " trailing", strings.Replace(string(b), `"timeoutMs":500`, `"timeoutMs":500,"timeoutMs":100`, 1), strings.Replace(string(b), `"timeoutMs":500`, `"timeoutMs":null`, 1), strings.Replace(string(b), `"command":"RUN_AUDIT"`, `"unknown":1,"command":"RUN_AUDIT"`, 1), strings.Repeat("x", MaxPayloadBytes+1)} {
		if _, err := Parse([]byte(data)); err == nil {
			t.Fatalf("accepted malformed command: %.80s", data)
		}
	}
	if Correlation(b) != validCommand().ExecutionID || Correlation([]byte(`{"executionId":"invalid"}`)) != "" {
		t.Fatal("unsafe correlation")
	}
}

func TestPolicyBoundedAndExplicit(t *testing.T) {
	path := filepath.Join(t.TempDir(), "inventory.json")
	b, _ := json.Marshal(testPolicy())
	if err := os.WriteFile(path, b, 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := LoadPolicy(path); err != nil {
		t.Fatal(err)
	}
	p := testPolicy()
	p.Targets[0].IP = "8.8.8.8"
	b, _ = json.Marshal(p)
	os.WriteFile(path, b, 0600)
	if _, err := LoadPolicy(path); err == nil {
		t.Fatal("accepted public target")
	}
	os.WriteFile(path, []byte(`{"targets":[]}`), 0600)
	if _, err := LoadPolicy(path); err == nil {
		t.Fatal("accepted empty inventory")
	}
}

func TestSharedEdgeFixturesMatchParser(t *testing.T) {
	for _, name := range []string{"tcp-connect", "recon", "dns-check", "tls-check"} {
		b, err := os.ReadFile(filepath.Join("../../../../contracts/fixtures/commands", "command."+name+".valid.json"))
		if err != nil {
			t.Fatal(err)
		}
		c, err := Parse(b)
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		issued, err := time.Parse(time.RFC3339Nano, c.Timestamp)
		if err != nil {
			t.Fatal(err)
		}
		policy := Policy{Targets: []Target{{ID: c.TargetID, IP: c.TargetIP, Ports: c.Ports(), Vectors: Capabilities(), TLSHostnames: []string{c.Parameters.TLSHostname}}}}
		if err = policy.Validate(c, c.NodeID, issued.Add(time.Millisecond)); err != nil {
			t.Fatalf("fixture %s violates Edge contract: %v", name, err)
		}
	}
}
