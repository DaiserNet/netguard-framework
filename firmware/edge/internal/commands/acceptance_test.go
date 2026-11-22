package commands

import (
	"encoding/json"
	"strings"
	"testing"
	"time"
)

// Acceptance regressions for exact JSON keys and explicit reconnaissance scope.
func TestRejectCaseVariantContractKeys(t *testing.T) {
	b, err := json.Marshal(validCommand())
	if err != nil {
		t.Fatal(err)
	}
	for _, keys := range [][2]string{{`"nodeId":`, `"NodeId":`}, {`"timeoutMs":`, `"TimeoutMs":`}} {
		t.Run(keys[1], func(t *testing.T) {
			payload := strings.Replace(string(b), keys[0], keys[1], 1)
			c, err := Parse([]byte(payload))
			if err == nil {
				err = testPolicy().Validate(c, "edge-test", time.Now())
			}
			if err == nil {
				t.Fatal("accepted a case-variant field absent from the versioned JSON contract")
			}
		})
	}
}

func TestRequireExplicitReconPortList(t *testing.T) {
	for _, ports := range []struct {
		name  string
		value []int
	}{{"missing", nil}, {"empty", []int{}}} {
		t.Run(ports.name, func(t *testing.T) {
			c := validCommand()
			c.Vector = "LIMITED_RECON"
			c.Parameters.Ports = ports.value
			if err := testPolicy().Validate(c, "edge-test", time.Now()); err == nil {
				t.Fatalf("accepted LIMITED_RECON without an explicit nonempty list; effective fallback ports=%v", c.Ports())
			}
		})
	}
}
