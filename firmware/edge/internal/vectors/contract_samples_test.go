package vectors

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"golang.org/x/net/dns/dnsmessage"
	"netguard/edge/internal/commands"
)

// Optional JSON artifacts let the monorepo's AJV suite validate real observations
// produced in the VM against the same schema consumed by Backend.
func TestContractTelemetrySamples(t *testing.T) {
	output := os.Getenv("NG_EDGE_TEST_ARTIFACT_DIR")
	if output == "" {
		t.Skip("set NG_EDGE_TEST_ARTIFACT_DIR to export real contract observations")
	}
	if err := os.MkdirAll(output, 0700); err != nil {
		t.Fatal(err)
	}
	plain, _ := New("")
	tcpPort := tcpServer(t)
	dnsPort := dnsServer(t, dnsmessage.RCodeSuccess, false, false, false)
	nxdomainPort := dnsServer(t, dnsmessage.RCodeNameError, false, false, false)
	tlsPort, ca := tlsServer(t, false)
	secure, err := New(ca)
	if err != nil {
		t.Fatal(err)
	}
	recon := vectorCommand("LIMITED_RECON", tcpPort)
	recon.Parameters.Ports = []int{tcpPort}
	samples := []struct {
		name    string
		runner  *Runner
		command commands.Command
	}{
		{"tcp", plain, vectorCommand("TCP_CONNECT", tcpPort)},
		{"recon", plain, recon},
		{"dns", plain, vectorCommand("DNS_CHECK", dnsPort)},
		{"nxdomain", plain, vectorCommand("DNS_CHECK", nxdomainPort)},
		{"tls", secure, vectorCommand("TLS_CHECK", tlsPort)},
	}
	for _, sample := range samples {
		result := sample.runner.Execute(context.Background(), sample.command)
		if result.Status != "SUCCESS" {
			t.Fatalf("%s: %+v", sample.name, result)
		}
		data, err := json.MarshalIndent(result, "", "  ")
		if err != nil {
			t.Fatal(err)
		}
		if err = os.WriteFile(filepath.Join(output, sample.name+".json"), append(data, '\n'), 0600); err != nil {
			t.Fatal(err)
		}
	}
}
