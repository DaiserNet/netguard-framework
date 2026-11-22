package config

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestUploadRequiresHTTPSAndExistingCapture(t *testing.T) {
	valid := UploadConfig{Enabled: true, URL: "https://backend.test/api/v1/evidence/pcap", TokenFile: "secrets/jwt", CAFile: "certs/ca.pem"}
	b, _ := json.Marshal(valid)
	got, e := parseUpload(b)
	if e != nil || got.Validate() != nil {
		t.Fatal(got, e)
	}
	for _, change := range []func(*UploadConfig){func(c *UploadConfig) { c.URL = "http://backend.test/api/v1/evidence/pcap" }, func(c *UploadConfig) { c.URL = "https://user:pass@backend.test/api/v1/evidence/pcap" }, func(c *UploadConfig) { c.URL += "?token=secret" }, func(c *UploadConfig) { c.URL = "https://backend.test/other" }, func(c *UploadConfig) { c.TokenFile = "" }, func(c *UploadConfig) { c.TokenFile = "bad\x00" }} {
		bad := valid
		change(&bad)
		if bad.Validate() == nil {
			t.Fatal("invalid upload accepted")
		}
	}
	for _, raw := range []string{`null`, `{"enabled":null}`, `{"enabled":"true"}`, `{"enabled":false,"enabled":true}`, `{"token":"inline"}`, `{"insecureSkipVerify":true}`, `{"tokenFile":null}`} {
		if _, e := parseUpload([]byte(raw)); e == nil {
			t.Fatal("accepted invalid upload config")
		}
	}
	if (ExecutionConfig{Upload: &valid}).Validate() == nil {
		t.Fatal("upload without execution/capture")
	}
	file := filepath.Join(t.TempDir(), "config.json")
	os.WriteFile(file, []byte(`{"execution":{"enabled":false,"upload":{"enabled":false,"tokenFile":"jwt","caFile":"ca.pem"}}}`), 0600)
	c, e := Load(file)
	if e != nil || c.Execution.Upload.TokenFile != filepath.Join(filepath.Dir(file), "jwt") || c.Execution.Upload.CAFile != filepath.Join(filepath.Dir(file), "ca.pem") {
		t.Fatal(c, e)
	}
}
