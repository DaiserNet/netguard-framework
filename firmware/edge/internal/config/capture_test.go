package config

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestCaptureConfigStrictAndLocalOnly(t *testing.T) {
	valid := CaptureConfig{Enabled: true, Directory: "state/pcap", InterfaceName: "eth0", HelperPath: filepath.Join(t.TempDir(), "tcpdump")}
	b, _ := json.Marshal(valid)
	got, err := parseCapture(b)
	if err != nil || got.Validate() != nil {
		t.Fatal(got, err)
	}
	for _, data := range []string{`null`, `{"enabled":null}`, `{"enabled":"true"}`, `{"enabled":false,"enabled":true}`, `{"directory":null}`, `{"interfaceName":5}`, `{"uploadURL":"https://example.invalid"}`, `{"tokenFile":"secret"}`} {
		if _, err := parseCapture([]byte(data)); err == nil {
			t.Fatalf("accepted %s", data)
		}
	}
	for _, change := range []func(*CaptureConfig){
		func(c *CaptureConfig) { c.Directory = "" },
		func(c *CaptureConfig) { c.HelperPath = "tcpdump" },
		func(c *CaptureConfig) { c.InterfaceName = "any" },
		func(c *CaptureConfig) { c.InterfaceName = "-i eth0" },
		func(c *CaptureConfig) { c.InterfaceName = "" },
		func(c *CaptureConfig) { c.Directory = "state\x00" },
	} {
		bad := valid
		change(&bad)
		if bad.Validate() == nil {
			t.Fatal("accepted invalid capture configuration")
		}
	}
	if err := (ExecutionConfig{Capture: &valid}).Validate(); err == nil {
		t.Fatal("capture without execution")
	}
	file := filepath.Join(t.TempDir(), "config.json")
	if err := os.WriteFile(file, []byte(`{"execution":{"enabled":false,"capture":{"enabled":false,"directory":"state/pcap"}}}`), 0600); err != nil {
		t.Fatal(err)
	}
	c, err := Load(file)
	if err != nil || c.Execution.Capture.Directory != filepath.Join(filepath.Dir(file), "state/pcap") {
		t.Fatal(c, err)
	}
}
