package commands

import (
	"encoding/json"
	"net/netip"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestMainContainmentRangesRemainExplicitlyAuthorized(t *testing.T) {
	for _, ip := range []string{"10.1.2.3", "172.16.0.1", "192.168.0.1", "127.0.0.1", "192.0.2.0", "198.51.100.255", "203.0.113.1", "100.64.0.0", "100.127.255.255"} {
		t.Run(ip, func(t *testing.T) {
			if !AllowedTargetIPv4(netip.MustParseAddr(ip)) {
				t.Fatal("main permits this laboratory range")
			}
			p := testPolicy()
			p.Targets[0].IP = ip
			b, _ := json.Marshal(p)
			file := filepath.Join(t.TempDir(), "policy.json")
			os.WriteFile(file, b, 0600)
			loaded, e := LoadPolicy(file)
			if e != nil {
				t.Fatal(e)
			}
			c := validCommand()
			c.TargetIP = ip
			if e = loaded.Validate(c, c.NodeID, time.Now()); e != nil {
				t.Fatal(e)
			}
			c.TargetIP = "203.0.113.200"
			if c.TargetIP == ip {
				c.TargetIP = "203.0.113.201"
			}
			if loaded.Validate(c, c.NodeID, time.Now()) == nil {
				t.Fatal("allowed an unlisted laboratory address")
			}
		})
	}
	for _, ip := range []string{"8.8.8.8", "100.63.255.255", "100.128.0.0", "192.0.3.1", "198.51.101.1", "203.0.114.1", "0.0.0.0", "169.254.1.1", "224.0.0.1", "::1", "::ffff:127.0.0.1"} {
		if AllowedTargetIPv4(netip.MustParseAddr(ip)) {
			t.Fatal("expanded containment", ip)
		}
	}
}
func TestMainDNSAssetAliasRequiresLocalResolverAuthorization(t *testing.T) {
	c := validCommand()
	c.Vector = "DNS_CHECK"
	c.Protocol = "DNS"
	port := 53
	c.Port = &port
	c.Parameters.DNSQuery = &DNSQuery{Domain: "app.netguard.local", RecordType: "A"}
	c.Parameters.DNSServer = "resolver-alias"
	p := testPolicy()
	p.Targets = append(p.Targets, Target{ID: "resolver-alias", IP: c.TargetIP, Ports: []int{53}, Vectors: []string{"DNS_CHECK"}})
	if e := p.Validate(c, c.NodeID, time.Now()); e != nil {
		t.Fatal(e)
	}
	for _, change := range []func(*Target){func(t *Target) { t.IP = "10.99.0.1" }, func(t *Target) { t.Ports = []int{5353} }, func(t *Target) { t.Vectors = []string{"TCP_CONNECT"} }} {
		bad := p
		bad.Targets = append([]Target(nil), p.Targets...)
		change(&bad.Targets[1])
		if bad.Validate(c, c.NodeID, time.Now()) == nil {
			t.Fatal("accepted an unauthorized DNS alias")
		}
	}
}
