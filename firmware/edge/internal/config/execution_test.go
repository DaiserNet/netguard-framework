package config

import (
	"os"
	"path/filepath"
	"testing"
)

func TestExecutionConfigStrictAndRequiresBackend(t *testing.T) {
	for _, data := range []string{`{"execution":null}`, `{"execution":{"enabled":true}}`, `{"execution":{"enabled":true,"policyFile":"policy.json","queueCapacity":0}}`, `{"execution":{"enabled":"true"}}`, `{"execution":{"enabled":false,"unknown":1}}`, `{"execution":{"enabled":false,"enabled":true}}`, `{"execution":{"enabled":false,"queueCapacity":null}}`} {
		if _, err := parse([]byte(data)); err == nil {
			t.Fatalf("accepted %s", data)
		}
	}
	file := filepath.Join(t.TempDir(), "config.json")
	if err := os.WriteFile(file, []byte(`{"execution":{"enabled":false,"policyFile":"inventory.json","caFile":"ca.pem"}}`), 0600); err != nil {
		t.Fatal(err)
	}
	c, err := Load(file)
	if err != nil {
		t.Fatal(err)
	}
	if c.Execution.PolicyFile != filepath.Join(filepath.Dir(file), "inventory.json") || c.Execution.CAFile != filepath.Join(filepath.Dir(file), "ca.pem") || c.Execution.QueueCapacity != 8 {
		t.Fatal("paths/defaults not applied")
	}
}
