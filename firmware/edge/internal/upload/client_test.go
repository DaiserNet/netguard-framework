package upload

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"testing"

	"netguard/edge/internal/capture"
	"netguard/edge/internal/commands"
	"netguard/edge/internal/vectors"
)

const execution = "11111111-1111-4111-8111-111111111111"

func artifact(t *testing.T) File {
	t.Helper()
	b := make([]byte, 24)
	copy(b, []byte{0xd4, 0xc3, 0xb2, 0xa1})
	binary.LittleEndian.PutUint16(b[4:], 2)
	binary.LittleEndian.PutUint16(b[6:], 4)
	binary.LittleEndian.PutUint32(b[16:], 65535)
	binary.LittleEndian.PutUint32(b[20:], 1)
	p := filepath.Join(t.TempDir(), "edge-test-"+execution+".pcap")
	if e := os.WriteFile(p, b, 0600); e != nil {
		t.Fatal(e)
	}
	return File{Path: p, NodeID: "edge-test", ExecutionID: execution, Size: 24}
}
func client(t *testing.T, s *httptest.Server) *Client {
	t.Helper()
	d := t.TempDir()
	ca := filepath.Join(d, "ca.pem")
	token := filepath.Join(d, "jwt")
	os.WriteFile(ca, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: s.Certificate().Raw}), 0600)
	os.WriteFile(token, []byte("test-only-jwt"), 0600)
	c, e := New(s.URL+"/api/v1/evidence/pcap", token, ca)
	if e != nil {
		t.Fatal(e)
	}
	t.Cleanup(c.Close)
	return c
}
func receipt(f File, hash string) Receipt {
	return Receipt{ID: "44444444-4444-4444-8444-444444444444", NodeID: f.NodeID, ExecutionID: f.ExecutionID, SHA256: hash, Size: f.Size, MIME: MIME, Status: "VERIFIED"}
}
func TestHTTPSMultipartMatchesMainContract(t *testing.T) {
	f := artifact(t)
	data, hash, e := Snapshot(f)
	if e != nil {
		t.Fatal(e)
	}
	expected := sha256.Sum256(data)
	if hash != hex.EncodeToString(expected[:]) {
		t.Fatal("wrong hash")
	}
	s := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.TLS == nil || r.Header.Get("Authorization") != "Bearer test-only-jwt" {
			t.Error("missing HTTPS/JWT")
		}
		reader, e := r.MultipartReader()
		if e != nil {
			t.Error(e)
			w.WriteHeader(400)
			return
		}
		fields := map[string]string{}
		for {
			p, e := reader.NextPart()
			if e == io.EOF {
				break
			}
			if e != nil {
				t.Error(e)
				return
			}
			b, _ := io.ReadAll(p)
			if p.FormName() == "file" {
				if p.Header.Get("Content-Type") != MIME || p.Header.Get("Content-Length") != strconv.Itoa(len(b)) || string(b) != string(data) {
					t.Error("file metadata/bytes mismatch")
				}
			} else {
				fields[p.FormName()] = string(b)
			}
		}
		if len(fields) != 4 || fields["executionId"] != f.ExecutionID || fields["nodeId"] != f.NodeID || fields["sha256Hash"] != hash || fields["fileName"] != filepath.Base(f.Path) {
			t.Error("multipart contract mismatch", fields)
		}
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(201)
		json.NewEncoder(w).Encode(receipt(f, hash))
	}))
	defer s.Close()
	if _, _, e = client(t, s).Send(context.Background(), f); e != nil {
		t.Fatal(e)
	}
}
func TestNeverConfirmOnTransferOrReceiptErrors(t *testing.T) {
	for _, mode := range []string{"401", "413", "500", "hash", "node", "execution", "size", "status", "mime", "id", "json", "redirect", "large"} {
		t.Run(mode, func(t *testing.T) {
			f := artifact(t)
			_, hash, _ := Snapshot(f)
			s := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if n, e := strconv.Atoi(mode); e == nil {
					w.WriteHeader(n)
					return
				}
				if mode == "redirect" {
					w.Header().Set("Location", "https://example.invalid/token")
					w.WriteHeader(307)
					return
				}
				w.Header().Set("Content-Type", "application/json")
				if mode == "json" {
					io.WriteString(w, "not JSON")
					return
				}
				if mode == "large" {
					w.Write(make([]byte, 17000))
					return
				}
				a := receipt(f, hash)
				switch mode {
				case "hash":
					a.SHA256 = "bad"
				case "node":
					a.NodeID = "other"
				case "execution":
					a.ExecutionID = "22222222-2222-4222-8222-222222222222"
				case "size":
					a.Size++
				case "status":
					a.Status = "PENDING"
				case "mime":
					a.MIME = "application/json"
				case "id":
					a.ID = "invalid"
				}
				json.NewEncoder(w).Encode(a)
			}))
			defer s.Close()
			c := client(t, s)
			result := vectors.Result{ExecutionID: f.ExecutionID, NodeID: f.NodeID, Status: "SUCCESS", ObservedResult: "ALLOWED", Metrics: map[string]any{}, LocalCapture: &vectors.LocalCapture{Path: f.Path, Size: f.Size}}
			result = c.Complete(nil)(context.Background(), commands.Command{}, result)
			if result.Status != "ERROR" || result.LocalCapture != nil || result.ObservedResult != "" {
				t.Fatal("unconfirmed result", result)
			}
			if _, e := os.Stat(f.Path); e != nil {
				t.Fatal("unconfirmed file removed")
			}
		})
	}
}
func TestVerifiedConfirmationAllowsCleanupAndPreservesVector(t *testing.T) {
	f := artifact(t)
	_, hash, _ := Snapshot(f)
	s := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(receipt(f, hash))
	}))
	defer s.Close()
	c := client(t, s)
	r := vectors.Result{ExecutionID: f.ExecutionID, NodeID: f.NodeID, Status: "REFUSED", Error: "TCP_RST", Metrics: map[string]any{"rawDiagnostic": "TCP_RST"}, LocalCapture: &vectors.LocalCapture{Path: f.Path, Size: f.Size}}
	r = c.Complete(nil)(context.Background(), commands.Command{}, r)
	if r.Status != "REFUSED" || r.Error != "TCP_RST" || r.LocalCapture != nil {
		t.Fatal(r)
	}
	if _, e := os.Stat(f.Path); !os.IsNotExist(e) {
		t.Fatal("confirmed file retained", e)
	}
	b, _ := json.Marshal(r)
	if strings.Contains(string(b), f.Path) || strings.Contains(string(b), "pcapEvidence") || strings.Contains(string(b), "LocalCapture") {
		t.Fatal("local path/PCAP classification escaped")
	}
}
func TestTLSCancellationAndInvalidFiles(t *testing.T) {
	f := artifact(t)
	s := httptest.NewTLSServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { t.Error("unexpected request") }))
	defer s.Close()
	c := client(t, s)
	u, e := New(s.URL+"/api/v1/evidence/pcap", c.tokenFile, "")
	if e != nil {
		t.Fatal(e)
	}
	defer u.Close()
	if _, _, e = u.Send(context.Background(), f); e == nil || e.Error() != "EVIDENCE_TLS_VERIFY_FAILED" {
		t.Fatal(e)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, _, e = c.Send(ctx, f); e == nil {
		t.Fatal("ignored cancel")
	}
	if _, e = New("http://example.invalid/api/v1/evidence/pcap", c.tokenFile, ""); e == nil {
		t.Fatal("accepted HTTP")
	}
	os.WriteFile(f.Path, []byte("not PCAP"), 0600)
	f.Size = 8
	if _, _, e = c.Send(context.Background(), f); e == nil {
		t.Fatal("accepted invalid file")
	}
	file, _ := os.OpenFile(f.Path, os.O_WRONLY, 0600)
	file.Truncate(capture.MaxBytes + 1)
	file.Close()
	f.Size = capture.MaxBytes + 1
	if _, _, e = c.Send(context.Background(), f); e == nil || e.Error() != "EVIDENCE_FILE_TOO_LARGE" {
		t.Fatal(e)
	}
}
func TestTokenRotationAndFileProtection(t *testing.T) {
	f := artifact(t)
	_, hash, _ := Snapshot(f)
	s := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer rotated-token" {
			t.Error("stale token")
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(receipt(f, hash))
	}))
	defer s.Close()
	c := client(t, s)
	os.WriteFile(c.tokenFile, []byte("rotated-token\n"), 0600)
	if _, _, e := c.Send(context.Background(), f); e != nil {
		t.Fatal(e)
	}
	if e := os.Chmod(c.tokenFile, 0644); e != nil {
		t.Fatal(e)
	}
	if _, e := c.token(); e == nil && runtime.GOOS != "windows" {
		t.Fatal("accepted public token")
	}
}

// Opt-in test called by tools/test-backend-main.cjs against unmodified main.
func TestBackendMainHTTPSContract(t *testing.T) {
	endpoint := os.Getenv("NG_EDGE_UPLOAD_TEST_URL")
	if endpoint == "" {
		t.Skip("main HTTPS fixture not configured")
	}
	f := artifact(t)
	if input := os.Getenv("NG_EDGE_PCAP_TEST_FILE"); input != "" {
		b, e := os.ReadFile(input)
		if e != nil {
			t.Fatal(e)
		}
		os.WriteFile(f.Path, b, 0600)
		f.Size = int64(len(b))
	}
	c, e := New(endpoint, os.Getenv("NG_EDGE_UPLOAD_TEST_TOKEN_FILE"), os.Getenv("NG_EDGE_UPLOAD_TEST_CA_FILE"))
	if e != nil {
		t.Fatal(e)
	}
	defer c.Close()
	first, hash, e := c.Send(context.Background(), f)
	if e != nil {
		t.Fatal(e)
	}
	second, hash2, e := c.Send(context.Background(), f)
	if e != nil || second.ID != first.ID || hash2 != hash {
		t.Fatal("not idempotent", e)
	}
	valid, validHash, err := Snapshot(f)
	if err != nil {
		t.Fatal(err)
	}
	for _, probe := range []struct {
		name  string
		data  []byte
		hash  string
		extra bool
	}{
		{"altered hash", valid, strings.Repeat("0", 64), false},
		{"invalid PCAP", []byte("invalid PCAP"), "", false},
		{"too large", make([]byte, capture.MaxBytes+1), "", false},
		{"unknown form metadata", valid, validHash, true},
	} {
		var body bytes.Buffer
		w := multipart.NewWriter(&body)
		hash := probe.hash
		if hash == "" {
			h := sha256.Sum256(probe.data)
			hash = hex.EncodeToString(h[:])
		}
		w.WriteField("executionId", f.ExecutionID)
		w.WriteField("nodeId", f.NodeID)
		w.WriteField("sha256Hash", hash)
		if probe.extra {
			w.WriteField("fileSizeBytes", strconv.Itoa(len(probe.data)))
		}
		part, _ := w.CreateFormFile("file", "probe.pcap")
		part.Write(probe.data)
		w.Close()
		request, _ := http.NewRequestWithContext(context.Background(), http.MethodPost, endpoint, &body)
		token, _ := c.token()
		request.Header.Set("Authorization", "Bearer "+token)
		request.Header.Set("Content-Type", w.FormDataContentType())
		response, err := c.http.Do(request)
		if err != nil {
			t.Fatal(err)
		}
		io.Copy(io.Discard, response.Body)
		response.Body.Close()
		if response.StatusCode != 400 {
			t.Fatalf("%s: expected 400, got %d", probe.name, response.StatusCode)
		}
	}
	os.WriteFile(c.tokenFile, []byte("invalid-jwt"), 0600)
	if _, _, e = c.Send(context.Background(), f); e == nil || e.Error() != "EVIDENCE_HTTP_401" {
		t.Fatal("invalid JWT accepted", e)
	}
	fmt.Println("verified main contract, repeated delivery and invalid JWT")
}
