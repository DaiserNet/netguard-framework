package delivery

import (
	"bufio"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"netguard/edge/internal/commands"
	"netguard/edge/internal/executor"
	"netguard/edge/internal/upload"
	"netguard/edge/internal/vectors"
)

func options(t *testing.T) Options {
	t.Helper()
	return Options{Directory: filepath.Join(t.TempDir(), "outbox"), NodeID: "edge-test", MaxEntries: 32, MaxPending: 8}
}
func openStore(t *testing.T, o Options) *Store {
	t.Helper()
	s, e := Open(o)
	if e != nil {
		t.Fatal(e)
	}
	t.Cleanup(func() { s.Close() })
	return s
}
func command(n int) commands.Command {
	now := time.Now().UTC()
	port := 8080
	return commands.Command{Command: "RUN_AUDIT", ExecutionID: fmt.Sprintf("%08d-1111-4111-8111-111111111111", n), TestCaseID: "22222222-2222-4222-8222-222222222222", AuditID: "audit", NodeID: "edge-test", Vector: "TCP_CONNECT", TargetID: "target", TargetIP: "127.0.0.1", Protocol: "TCP", Port: &port, Timestamp: now.Format(time.RFC3339Nano), Parameters: commands.Parameters{TimeoutMS: 500, CommandID: fmt.Sprintf("%08d-3333-4333-8333-333333333333", n), ContractVersion: commands.ContractVersion, ExpiresAt: now.Add(time.Minute).Format(time.RFC3339Nano)}}
}
func result(c commands.Command) vectors.Result {
	return vectors.Result{ExecutionID: c.ExecutionID, NodeID: c.NodeID, TargetID: c.TargetID, Status: "SUCCESS", ObservedResult: "ALLOWED", Timestamp: time.Now().UTC().Format(time.RFC3339Nano), Metrics: map[string]any{"tcpDiagnostic": "TCP_CONNECTED"}}
}
func complete(t *testing.T, s *Store, c commands.Command) {
	t.Helper()
	if e := s.Accept(c); e != nil {
		t.Fatal(e)
	}
	if e := s.Begin(c); e != nil {
		t.Fatal(e)
	}
	if e := s.Complete(c, result(c)); e != nil {
		t.Fatal(e)
	}
}
func eventually(t *testing.T, fn func() bool) {
	t.Helper()
	deadline := time.Now().Add(8 * time.Second)
	for time.Now().Before(deadline) {
		if fn() {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("condition not reached")
}

type publisher struct {
	mu        sync.Mutex
	offline   bool
	messages  []Message
	uncertain bool
}

func (p *publisher) Publish(_ context.Context, topic string, b []byte) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.offline {
		return errors.New("MQTT_NOT_READY")
	}
	p.messages = append(p.messages, Message{topic, append(json.RawMessage(nil), b...)})
	if p.uncertain {
		p.uncertain = false
		return errors.New("MQTT_PUBLISH_UNCONFIRMED")
	}
	return nil
}
func startWorker(t *testing.T, s *Store, p Publisher, u Uploader) func() {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	w := Worker{Store: s, Publisher: p, Uploader: u, RetryDelay: func(int) time.Duration { return 10 * time.Millisecond }}
	go func() { done <- w.Run(ctx) }()
	return func() {
		cancel()
		select {
		case e := <-done:
			if e != nil {
				t.Error(e)
			}
		case <-time.After(5 * time.Second):
			t.Error("worker did not stop")
		}
	}
}
func pcap(t *testing.T, dir string) string {
	t.Helper()
	if e := os.MkdirAll(dir, 0700); e != nil {
		t.Fatal(e)
	}
	b := make([]byte, 24)
	binary.LittleEndian.PutUint32(b, 0xa1b2c3d4)
	binary.LittleEndian.PutUint16(b[4:], 2)
	binary.LittleEndian.PutUint16(b[6:], 4)
	binary.LittleEndian.PutUint32(b[16:], 65535)
	binary.LittleEndian.PutUint32(b[20:], 1)
	path := filepath.Join(dir, "capture.pcap")
	if e := os.WriteFile(path, b, 0600); e != nil {
		t.Fatal(e)
	}
	return path
}

func TestLockIntegrityAndOrphanRecovery(t *testing.T) {
	o := options(t)
	s := openStore(t, o)
	if other, e := Open(o); e == nil {
		other.Close()
		t.Fatal("two processes may write the same outbox")
	}
	c := command(1)
	complete(t, s, c)
	if e := os.WriteFile(filepath.Join(o.Directory, ".tmp-orphan"), []byte("incomplete"), 0600); e != nil {
		t.Fatal(e)
	}
	s.Close()
	s = openStore(t, o)
	if _, e := os.Stat(filepath.Join(o.Directory, ".tmp-orphan")); !errors.Is(e, os.ErrNotExist) {
		t.Fatal("orphan not removed")
	}
	if s.Stats().Pending != 1 {
		t.Fatal(s.Stats())
	}
	s.Close()
	path := filepath.Join(o.Directory, c.ExecutionID+".json")
	b, e := os.ReadFile(path)
	if e != nil {
		t.Fatal(e)
	}
	b = []byte(strings.Replace(string(b), "TCP_CONNECTED", "TCP_TAMPERED!", 1))
	if e = os.WriteFile(path, b, 0600); e != nil {
		t.Fatal(e)
	}
	if bad, e := Open(o); e == nil {
		bad.Close()
		t.Fatal("corrupt record accepted")
	} else if e.Error() != "OUTBOX_CHECKSUM_MISMATCH" {
		t.Fatal(e)
	}
	if _, e = os.Stat(path); e != nil {
		t.Fatal("corrupt evidence silently discarded")
	}
}

func TestPrivateDirectoryAndSymlink(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("Unix permissions tested on ARM64")
	}
	o := options(t)
	if e := os.MkdirAll(o.Directory, 0755); e != nil {
		t.Fatal(e)
	}
	os.Chmod(o.Directory, 0755)
	if s, e := Open(o); e == nil {
		s.Close()
		t.Fatal("public directory accepted")
	}
	os.Chmod(o.Directory, 0700)
	target := filepath.Join(t.TempDir(), "target")
	os.WriteFile(target, []byte("unchanged"), 0600)
	if e := os.Symlink(target, filepath.Join(o.Directory, ".lock")); e != nil {
		t.Fatal(e)
	}
	if s, e := Open(o); e == nil {
		s.Close()
		t.Fatal("symlink lock accepted")
	}
	b, _ := os.ReadFile(target)
	if string(b) != "unchanged" {
		t.Fatal("followed symlink")
	}
}

func TestReservationsQuotasAndPruning(t *testing.T) {
	o := options(t)
	o.MaxBytes = MetadataReserve
	o.MaxPending = 1
	s := openStore(t, o)
	c := command(1)
	if e := s.Accept(c); e != nil {
		t.Fatal(e)
	}
	if e := s.Accept(command(2)); !errors.Is(e, ErrFull) {
		t.Fatal("pending quota", e)
	}
	if v := s.Stats(); v.Bytes+v.ReservedBytes != MetadataReserve {
		t.Fatal(v)
	}
	if e := s.Complete(c, result(c)); e != nil {
		t.Fatal(e)
	}
	// Pending data must survive retention; only delivered tombstones are pruned.
	s.mu.Lock()
	r := clone(s.items[c.ExecutionID])
	r.RetainUntil = time.Now().Add(-time.Hour)
	e := s.saveLocked(r)
	if e == nil {
		e = s.pruneLocked(time.Now())
	}
	s.mu.Unlock()
	if e != nil {
		t.Fatal(e)
	}
	if s.Stats().Entries != 1 {
		t.Fatal("pending entry evicted")
	}
	stop := startWorker(t, s, &publisher{}, nil)
	eventually(t, func() bool { return !s.Pending() })
	stop()
	if e = s.Accept(command(2)); e != nil {
		t.Fatal(e)
	}
	if s.Stats().Entries != 1 {
		t.Fatal("delivered expired entry not pruned")
	}
	o2 := options(t)
	o2.Evidence = true
	o2.MaxBytes = MaxRecordBytes
	s2 := openStore(t, o2)
	if e = s2.Accept(command(3)); e != nil {
		t.Fatal(e)
	}
	if e = s2.Accept(command(4)); !errors.Is(e, ErrFull) {
		t.Fatal("evidence reservation exceeded", e)
	}
}

func TestInterruptedExecutionAndPersistentDedupe(t *testing.T) {
	o := options(t)
	s := openStore(t, o)
	c := command(1)
	if e := s.Accept(c); e != nil {
		t.Fatal(e)
	}
	s.Begin(c)
	s.Close()
	s = openStore(t, o)
	duplicate, e := s.Check(c)
	if e != nil || !duplicate {
		t.Fatal(duplicate, e)
	}
	s.mu.Lock()
	r := clone(s.items[c.ExecutionID])
	s.mu.Unlock()
	if !r.Finished || !strings.Contains(string(r.Events[len(r.Events)-1].Payload), "EXECUTION_INTERRUPTED") {
		t.Fatal("lost interrupted execution")
	}
	conflict := c
	conflict.TargetIP = "127.0.0.2"
	if _, e = s.Check(conflict); e == nil {
		t.Fatal("altered command accepted")
	}
	conflict = c
	conflict.ExecutionID = command(2).ExecutionID
	if _, e = s.Check(conflict); e == nil {
		t.Fatal("reused command id")
	}
}

func TestReducedEntryLimitFailsWithoutDiscardingRecords(t *testing.T) {
	o := options(t)
	s := openStore(t, o)
	complete(t, s, command(1))
	complete(t, s, command(2))
	s.Close()
	o.MaxEntries, o.MaxPending = 1, 1
	if bad, err := Open(o); err == nil {
		bad.Close()
		t.Fatal("stored entries exceeded reduced configuration")
	} else if err.Error() != "OUTBOX_CONFIG_BELOW_STORED_USAGE" {
		t.Fatal(err)
	}
	files, _ := filepath.Glob(filepath.Join(o.Directory, "*.json"))
	if len(files) != 2 {
		t.Fatal("changing a quota discarded pending data")
	}
}

func TestWorkerOfflineRestartOrderingAndUncertainAck(t *testing.T) {
	o := options(t)
	s := openStore(t, o)
	c := command(1)
	if e := s.Accept(c); e != nil {
		t.Fatal(e)
	}
	for _, status := range []string{"RECEIVED", "RUNNING"} {
		b, _ := json.Marshal(map[string]any{"nodeId": c.NodeID, "executionId": c.ExecutionID, "status": status})
		if e := s.Publish(context.Background(), "netguard/nodes/edge-test/result", b); e != nil {
			t.Fatal(e)
		}
	}
	if e := s.Complete(c, result(c)); e != nil {
		t.Fatal(e)
	}
	p := &publisher{offline: true}
	stop := startWorker(t, s, p, nil)
	eventually(t, func() bool { s.mu.Lock(); defer s.mu.Unlock(); return s.items[c.ExecutionID].Attempts > 0 })
	stop()
	s.Close()
	s = openStore(t, o)
	p.offline = false
	p.uncertain = true
	stop = startWorker(t, s, p, nil)
	eventually(t, func() bool { return !s.Pending() })
	stop()
	p.mu.Lock()
	defer p.mu.Unlock()
	if len(p.messages) != 4 || string(p.messages[0].Payload) != string(p.messages[1].Payload) || !strings.Contains(string(p.messages[2].Payload), "RUNNING") || !strings.HasSuffix(p.messages[3].Topic, "/telemetry") {
		t.Fatal(p.messages)
	}
	// The duplicate is intentional: broker ACK loss cannot imply exactly-once delivery.
	s.Close()
	s = openStore(t, o)
	if dup, e := s.Check(c); e != nil || !dup || s.Pending() {
		t.Fatal("delivered tombstone lost", dup, e)
	}
}

func TestHTTPSReceiptLossAndDurableEvidence(t *testing.T) {
	o := options(t)
	o.Evidence = true
	o.CaptureDirectory = filepath.Join(t.TempDir(), "captures")
	s := openStore(t, o)
	c := command(1)
	path := pcap(t, o.CaptureDirectory)
	r := result(c)
	r.LocalCapture = &vectors.LocalCapture{Path: path, Size: 24}
	if e := s.Accept(c); e != nil {
		t.Fatal(e)
	}
	if e := s.Complete(c, r); e != nil {
		t.Fatal(e)
	}
	var calls atomic.Int32
	var mu sync.Mutex
	rows := map[string]upload.Receipt{}
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		if req.URL.Path != "/api/v1/evidence/pcap" || req.Header.Get("Authorization") != "Bearer fixture-token" {
			w.WriteHeader(401)
			return
		}
		if e := req.ParseMultipartForm(6 * 1024 * 1024); e != nil {
			t.Error(e)
			w.WriteHeader(400)
			return
		}
		defer req.MultipartForm.RemoveAll()
		f, _, e := req.FormFile("file")
		if e != nil {
			t.Error(e)
			return
		}
		b, _ := io.ReadAll(f)
		f.Close()
		h := sha256.Sum256(b)
		hash := hex.EncodeToString(h[:])
		if hash != req.FormValue("sha256Hash") {
			t.Error("hash mismatch")
		}
		receipt := upload.Receipt{ID: "77777777-7777-4777-8777-777777777777", NodeID: req.FormValue("nodeId"), ExecutionID: req.FormValue("executionId"), SHA256: hash, Size: int64(len(b)), MIME: upload.MIME, Status: "VERIFIED"}
		mu.Lock()
		rows[receipt.ExecutionID+hash] = receipt
		mu.Unlock()
		if calls.Add(1) == 1 {
			conn, _, e := w.(http.Hijacker).Hijack()
			if e == nil {
				conn.Close()
			}
			return
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(receipt)
	}))
	defer server.Close()
	dir := t.TempDir()
	ca := filepath.Join(dir, "ca.crt")
	token := filepath.Join(dir, "token")
	os.WriteFile(ca, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: server.Certificate().Raw}), 0600)
	os.WriteFile(token, []byte("fixture-token"), 0600)
	u, e := upload.New(server.URL+"/api/v1/evidence/pcap", token, ca)
	if e != nil {
		t.Fatal(e)
	}
	defer u.Close()
	// Crash/restart between execution and transfer retains both bytes and the original observation.
	s.Close()
	s = openStore(t, o)
	p := &publisher{}
	stop := startWorker(t, s, p, u)
	eventually(t, func() bool { return !s.Pending() })
	stop()
	mu.Lock()
	count := len(rows)
	mu.Unlock()
	if calls.Load() != 2 || count != 1 {
		t.Fatal("idempotent retry", calls.Load(), count)
	}
	if _, e = os.Stat(path); !errors.Is(e, os.ErrNotExist) {
		t.Fatal("source not removed after confirmed durable receipt", e)
	}
	s.mu.Lock()
	a := s.items[c.ExecutionID].Evidence
	s.mu.Unlock()
	if a.Receipt == nil || len(a.Data) != 0 {
		t.Fatal("receipt not committed / bytes retained")
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if len(p.messages) != 1 || !strings.Contains(string(p.messages[0].Payload), "TCP_CONNECTED") || strings.Contains(string(p.messages[0].Payload), "pcap") || strings.Contains(string(p.messages[0].Payload), "TRANSFER") {
		t.Fatal(p.messages)
	}
}

type rejectingUploader struct{ calls atomic.Int32 }

func (u *rejectingUploader) Send(context.Context, upload.File) (upload.Receipt, string, error) {
	u.calls.Add(1)
	return upload.Receipt{}, "", errors.New("EVIDENCE_HTTP_401")
}
func TestPermanentFailureRetainsDataAndAllowsOtherResults(t *testing.T) {
	o := options(t)
	o.Evidence = true
	o.CaptureDirectory = filepath.Join(t.TempDir(), "captures")
	s := openStore(t, o)
	c := command(1)
	path := pcap(t, o.CaptureDirectory)
	r := result(c)
	r.LocalCapture = &vectors.LocalCapture{Path: path, Size: 24}
	s.Accept(c)
	if e := s.Complete(c, r); e != nil {
		t.Fatal(e)
	}
	complete(t, s, command(2))
	u := &rejectingUploader{}
	p := &publisher{}
	stop := startWorker(t, s, p, u)
	eventually(t, func() bool { return s.Stats().Blocked == 1 && s.Stats().Pending == 1 })
	time.Sleep(50 * time.Millisecond)
	stop()
	if u.calls.Load() != 1 {
		t.Fatal("permanent error retried", u.calls.Load())
	}
	if _, e := os.Stat(path); e != nil {
		t.Fatal("unconfirmed source deleted")
	}
	s.Close()
	s = openStore(t, o)
	stop = startWorker(t, s, p, u)
	eventually(t, func() bool { return s.Stats().Blocked == 1 })
	stop()
	if u.calls.Load() != 2 {
		t.Fatal("restart did not retry corrected credentials")
	}
}

func TestExecutorDoesNotRepeatAfterRestartOrQuota(t *testing.T) {
	o := options(t)
	o.MaxPending = 1
	s := openStore(t, o)
	var calls atomic.Int32
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	policy := commands.Policy{Targets: []commands.Target{{ID: "target", IP: "127.0.0.1", Ports: []int{8080}, Vectors: commands.Capabilities()}}}
	engine := func(store *Store) *executor.Executor {
		e := executor.New("edge-test", policy, 2, store, func(_ context.Context, c commands.Command) vectors.Result { calls.Add(1); return result(c) }, logger)
		e.Durable = store
		return e
	}
	e := engine(s)
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { e.Run(ctx); close(done) }()
	c := command(1)
	b, _ := json.Marshal(c)
	if err := e.Submit(ctx, b); err != nil {
		t.Fatal(err)
	}
	eventually(t, func() bool { s.mu.Lock(); defer s.mu.Unlock(); return s.items[c.ExecutionID].Finished })
	other, _ := json.Marshal(command(2))
	if err := e.Submit(ctx, other); !errors.Is(err, ErrFull) {
		t.Fatal(err)
	}
	cancel()
	<-done
	s.Close()
	s = openStore(t, o)
	e = engine(s)
	if err := e.Submit(context.Background(), b); err != nil {
		t.Fatal(err)
	}
	if calls.Load() != 1 {
		t.Fatal("duplicate or full queue opened sockets")
	}
}

func TestProcessCrashHelper(t *testing.T) {
	if os.Getenv("NG_OUTBOX_CRASH_HELPER") != "1" {
		t.Skip("subprocess only")
	}
	s, e := Open(Options{Directory: os.Getenv("NG_OUTBOX_CRASH_DIRECTORY"), NodeID: "edge-test", MaxEntries: 32, MaxPending: 8})
	if e != nil {
		t.Fatal(e)
	}
	c := command(1)
	if e = s.Accept(c); e != nil {
		t.Fatal(e)
	}
	if e = s.Complete(c, result(c)); e != nil {
		t.Fatal(e)
	}
	if e = s.Accept(command(2)); e != nil {
		t.Fatal(e)
	}
	fmt.Println("CRASH_READY")
	time.Sleep(time.Hour)
}
func TestSIGKILLRecovery(t *testing.T) {
	o := options(t)
	cmd := exec.Command(os.Args[0], "-test.run=^TestProcessCrashHelper$", "-test.timeout=1m")
	cmd.Env = append(os.Environ(), "NG_OUTBOX_CRASH_HELPER=1", "NG_OUTBOX_CRASH_DIRECTORY="+o.Directory)
	stdout, e := cmd.StdoutPipe()
	if e != nil {
		t.Fatal(e)
	}
	cmd.Stderr = os.Stderr
	if e = cmd.Start(); e != nil {
		t.Fatal(e)
	}
	defer func() { cmd.Process.Kill(); cmd.Wait() }()
	ready := make(chan bool, 1)
	go func() {
		scan := bufio.NewScanner(stdout)
		for scan.Scan() {
			if scan.Text() == "CRASH_READY" {
				ready <- true
				return
			}
		}
		ready <- false
	}()
	select {
	case ok := <-ready:
		if !ok {
			t.Fatal("child failed")
		}
	case <-time.After(10 * time.Second):
		t.Fatal("child timed out")
	}
	if e = cmd.Process.Kill(); e != nil {
		t.Fatal(e)
	}
	cmd.Wait()
	s := openStore(t, o)
	s.mu.Lock()
	a, b := s.items[command(1).ExecutionID], s.items[command(2).ExecutionID]
	s.mu.Unlock()
	if !a.Finished || a.Final == nil || !b.Finished || !strings.Contains(string(b.Events[0].Payload), "EXECUTION_INTERRUPTED") {
		t.Fatal("crash recovery lost observation")
	}
	t.Log("forced process death: completed result recovered; unfinished audit interrupted without replay")
}

func TestBackoffAndFailureClassification(t *testing.T) {
	for i, want := range []time.Duration{2, 4, 8, 16, 30, 30} {
		if got := Backoff(i + 1); got != want*time.Second {
			t.Fatal(got, want)
		}
	}
	for _, code := range []string{"EVIDENCE_HTTP_400", "EVIDENCE_HTTP_401", "EVIDENCE_TLS_VERIFY_FAILED", "EVIDENCE_CONFIRMATION_MISMATCH"} {
		if transient(errors.New(code)) {
			t.Fatal(code)
		}
	}
	for _, code := range []string{"EVIDENCE_HTTP_503", "EVIDENCE_HTTP_429", "EVIDENCE_TRANSFER_UNCONFIRMED", "MQTT_NO_MATCHING_SUBSCRIBERS"} {
		if !transient(errors.New(code)) {
			t.Fatal(code)
		}
	}
}
