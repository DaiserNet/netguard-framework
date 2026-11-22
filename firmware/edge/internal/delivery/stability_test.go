package delivery

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net"
	"os"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"

	"netguard/edge/internal/commands"
	"netguard/edge/internal/executor"
	"netguard/edge/internal/upload"
	"netguard/edge/internal/vectors"
)

type verifyingReceiver struct{ uploads atomic.Int32 }

func (v *verifyingReceiver) Send(_ context.Context, f upload.File) (upload.Receipt, string, error) {
	_, hash, err := upload.Snapshot(f)
	if err != nil {
		return upload.Receipt{}, "", err
	}
	v.uploads.Add(1)
	return upload.Receipt{ID: f.ExecutionID, ExecutionID: f.ExecutionID, NodeID: f.NodeID,
		SHA256: hash, Size: f.Size, MIME: upload.MIME, Status: "VERIFIED"}, hash, nil
}

func TestRepeatedAuditsReleaseSocketsAndFiles(t *testing.T) {
	const count = 32
	o := options(t)
	o.MaxEntries = count + 1
	o.MaxPending = 1
	o.Evidence = true
	o.CaptureDirectory = filepath.Join(t.TempDir(), "pcap")
	s := openStore(t, o)
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	peerDone := make(chan error, 1)
	go func() {
		for range count {
			conn, err := listener.Accept()
			if err != nil {
				peerDone <- err
				return
			}
			conn.SetReadDeadline(time.Now().Add(3 * time.Second))
			_, err = io.Copy(io.Discard, conn)
			conn.Close()
			if err != nil {
				peerDone <- err
				return
			}
		}
		peerDone <- nil
	}()
	port := listener.Addr().(*net.TCPAddr).Port
	policy := commands.Policy{Targets: []commands.Target{{ID: "target", IP: "127.0.0.1", Ports: []int{port}, Vectors: []string{"TCP_CONNECT"}}}}
	v, err := vectors.New("")
	if err != nil {
		t.Fatal(err)
	}
	// The network operation is real and uses loopback. A minimal PCAP fixture
	// keeps this regression runnable on hosts without libpcap or raw sockets.
	header, err := os.ReadFile(pcap(t, t.TempDir()))
	if err != nil {
		t.Fatal(err)
	}
	if err = os.Mkdir(o.CaptureDirectory, 0700); err != nil {
		t.Fatal(err)
	}
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	e := executor.New(o.NodeID, policy, 1, s, func(ctx context.Context, c commands.Command) vectors.Result {
		r := v.Execute(ctx, c)
		file := filepath.Join(o.CaptureDirectory, c.ExecutionID+".pcap")
		if err := os.WriteFile(file, header, 0600); err != nil {
			t.Error(err)
			return r
		}
		r.LocalCapture = &vectors.LocalCapture{Path: file, Size: int64(len(header))}
		return r
	}, logger)
	e.Durable = s
	ctx, cancel := context.WithCancel(context.Background())
	workerDone := make(chan struct{})
	go func() { defer close(workerDone); e.Run(ctx) }()
	defer func() { cancel(); <-workerDone }()
	p, u := &publisher{}, &verifyingReceiver{}
	stop := startWorker(t, s, p, u)
	defer stop()
	for i := 1; i <= count; i++ {
		c := command(i)
		c.Port = &port
		b, _ := json.Marshal(c)
		if err = e.Submit(ctx, b); err != nil {
			t.Fatalf("audit %d: %v", i, err)
		}
		eventually(t, func() bool { return !s.Pending() })
		if _, err = os.Stat(filepath.Join(o.CaptureDirectory, c.ExecutionID+".pcap")); !errors.Is(err, os.ErrNotExist) {
			t.Fatalf("audit %d left its original capture: %v", i, err)
		}
	}
	select {
	case err = <-peerDone:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("a TCP connection did not close")
	}
	if v := s.Stats(); v.Entries != count || v.Pending != 0 || v.Blocked != 0 || v.ReservedBytes != 0 {
		t.Fatal(v)
	}
	if files, err := filepath.Glob(filepath.Join(o.Directory, ".tmp-*")); err != nil || len(files) != 0 {
		t.Fatal("staged upload files remain", files, err)
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if u.uploads.Load() != count || len(p.messages) != 3*count {
		t.Fatal("missing or duplicate deliveries", u.uploads.Load(), len(p.messages))
	}
	for i := 2; i < len(p.messages); i += 3 {
		var result vectors.Result
		if err := json.Unmarshal(p.messages[i].Payload, &result); err != nil || result.Status != "SUCCESS" || result.ObservedResult != "ALLOWED" {
			t.Fatal("missing positive TCP observation", result, err)
		}
	}
}
