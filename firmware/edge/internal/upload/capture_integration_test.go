package upload

import (
	"context"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"netguard/edge/internal/capture"
	"netguard/edge/internal/commands"
	"netguard/edge/internal/vectors"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestRealCaptureToVerifiedHTTPS(t *testing.T) {
	helper := os.Getenv("NG_EDGE_CAPTURE_HELPER")
	if helper == "" {
		t.Skip("set NG_EDGE_CAPTURE_HELPER for real libpcap and HTTPS integration")
	}
	l, e := net.Listen("tcp", "127.0.0.1:0")
	if e != nil {
		t.Fatal(e)
	}
	defer l.Close()
	go func() {
		for {
			c, e := l.Accept()
			if e != nil {
				return
			}
			c.Close()
		}
	}()
	port := l.Addr().(*net.TCPAddr).Port
	now := time.Now().UTC()
	cmd := commands.Command{Command: "RUN_AUDIT", ExecutionID: execution, TestCaseID: "22222222-2222-4222-8222-222222222222", AuditID: "audit", NodeID: "edge-test", TargetID: "debian", TargetIP: "127.0.0.1", Vector: "TCP_CONNECT", Protocol: "TCP", Port: &port, Timestamp: now.Format(time.RFC3339Nano), Parameters: commands.Parameters{CommandID: "33333333-3333-4333-8333-333333333333", ContractVersion: "1.0.0", ExpiresAt: now.Add(time.Minute).Format(time.RFC3339Nano), TimeoutMS: 5000}}
	m, e := capture.New(filepath.Join(t.TempDir(), "pcaps"), helper, "lo")
	if e != nil {
		t.Fatal(e)
	}
	v, _ := vectors.New("")
	r := capture.Runner{Manager: m, NodeID: cmd.NodeID, Policy: commands.Policy{Targets: []commands.Target{{ID: cmd.TargetID, IP: cmd.TargetIP, Ports: []int{port}, Vectors: commands.Capabilities()}}}, Vector: v.Execute}
	result := r.Execute(context.Background(), cmd)
	if result.Status != "SUCCESS" || result.LocalCapture == nil || result.LocalCapture.Size <= 24 {
		t.Fatal("capture failed", result)
	}
	f := File{Path: result.LocalCapture.Path, Size: result.LocalCapture.Size, NodeID: cmd.NodeID, ExecutionID: cmd.ExecutionID}
	b, hash, e := Snapshot(f)
	if e != nil {
		t.Fatal(e)
	}
	s := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		if e := req.ParseMultipartForm(6 * 1024 * 1024); e != nil {
			t.Error(e)
			w.WriteHeader(400)
			return
		}
		defer req.MultipartForm.RemoveAll()
		file, _, e := req.FormFile("file")
		if e != nil {
			t.Error(e)
			w.WriteHeader(400)
			return
		}
		defer file.Close()
		received, _ := io.ReadAll(file)
		if string(received) != string(b) || req.FormValue("sha256Hash") != hash {
			t.Error("capture changed during upload")
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(receipt(f, hash))
	}))
	defer s.Close()
	result = client(t, s).Complete(nil)(context.Background(), cmd, result)
	if result.Status != "SUCCESS" || result.LocalCapture != nil {
		t.Fatal(result)
	}
	if _, e := os.Stat(f.Path); !os.IsNotExist(e) {
		t.Fatal("confirmed capture retained")
	}
	if d := os.Getenv("NG_EDGE_TEST_ARTIFACT_DIR"); d != "" {
		os.MkdirAll(d, 0700)
		os.WriteFile(filepath.Join(d, "edge10-tcp.pcap"), b, 0600)
		j, _ := json.Marshal(result)
		os.WriteFile(filepath.Join(d, "edge10-tcp.json"), j, 0600)
	}
}
