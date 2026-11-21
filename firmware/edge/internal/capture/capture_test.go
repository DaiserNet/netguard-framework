package capture

import (
	"bytes"
	"context"
	"encoding/binary"
	"fmt"
	"io"
	"net"
	"netguard/edge/internal/commands"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
)

func testCommand() commands.Command {
	port := 8080
	now := time.Now().UTC()
	return commands.Command{Command: "RUN_AUDIT", ExecutionID: "11111111-1111-4111-8111-111111111111", TestCaseID: "22222222-2222-4222-8222-222222222222", AuditID: "audit", NodeID: "edge-test", Vector: "TCP_CONNECT", TargetID: "debian", TargetIP: "127.0.0.1", Protocol: "TCP", Port: &port, Timestamp: now.Format(time.RFC3339Nano), Parameters: commands.Parameters{TimeoutMS: 5000, CommandID: "33333333-3333-4333-8333-333333333333", ContractVersion: commands.ContractVersion, ExpiresAt: now.Add(time.Minute).Format(time.RFC3339Nano)}}
}
func header() []byte {
	b := make([]byte, 24)
	copy(b, []byte{0xd4, 0xc3, 0xb2, 0xa1})
	binary.LittleEndian.PutUint16(b[4:], 2)
	binary.LittleEndian.PutUint16(b[6:], 4)
	binary.LittleEndian.PutUint32(b[16:], 1514)
	binary.LittleEndian.PutUint32(b[20:], 1)
	return b
}
func record() []byte {
	b := make([]byte, 24)
	binary.LittleEndian.PutUint32(b[8:], 8)
	binary.LittleEndian.PutUint32(b[12:], 8)
	return b
}
func TestCaptureHelper(t *testing.T) {
	if os.Getenv("NG_CAPTURE_HELPER") != "1" {
		return
	}
	mode := os.Getenv("NG_CAPTURE_MODE")
	if mode == "denied" {
		fmt.Fprintln(os.Stderr, "tcpdump: You don't have permission to capture on that device")
		os.Exit(1)
	}
	os.Stdout.Write(header())
	fmt.Fprintln(os.Stderr, "tcpdump: listening on lo, link-type EN10MB")
	if mode == "stream" {
		for i := 0; i < 1000; i++ {
			os.Stdout.Write(record())
		}
	}
	time.Sleep(20 * time.Second)
	os.Exit(0)
}
func fakeManager(t *testing.T, mode string) *Manager {
	if runtime.GOOS != "linux" {
		t.Skip("libpcap process capture requires Linux")
	}
	t.Helper()
	t.Setenv("NG_CAPTURE_HELPER", "1")
	t.Setenv("NG_CAPTURE_MODE", mode)
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	helper := filepath.Join(t.TempDir(), "helper")
	script := "#!/bin/sh\nexec '" + strings.ReplaceAll(exe, "'", "'\\''") + "' -test.run=^TestCaptureHelper$ -- \"$@\"\n"
	if err = os.WriteFile(helper, []byte(script), 0700); err != nil {
		t.Fatal(err)
	}
	m, err := New(filepath.Join(t.TempDir(), "captures"), helper, "lo")
	if err != nil {
		t.Fatal(err)
	}
	return m
}
func TestWholeRecordsSizeBoundAndInvalidPCAP(t *testing.T) {
	source := append(header(), append(record(), record()...)...)
	var out bytes.Buffer
	n, packets, reason, err := writePCAP(&out, bytes.NewReader(source), 64, 1514, 1000)
	if err != nil || n != 48 || packets != 1 || reason != "SIZE_LIMIT" || ValidatePCAP(out.Bytes()) != nil {
		t.Fatalf("n=%d p=%d reason=%s err=%v", n, packets, reason, err)
	}
	for _, b := range [][]byte{[]byte("invalid"), append(header(), record()[:20]...), append(make([]byte, 24), record()...)} {
		if ValidatePCAP(b) == nil {
			t.Fatal("accepted malformed PCAP")
		}
	}
}

func TestFiveMiBCaptureBoundary(t *testing.T) {
	h := header()
	binary.LittleEndian.PutUint32(h[16:], Snaplen)
	packet := make([]byte, 16+Snaplen)
	binary.LittleEndian.PutUint32(packet[8:], Snaplen)
	binary.LittleEndian.PutUint32(packet[12:], Snaplen)
	source := append(h, bytes.Repeat(packet, 90)...)
	var out bytes.Buffer
	n, _, reason, err := writePCAP(&out, bytes.NewReader(source), MaxBytes, Snaplen, MaxPackets)
	if err != nil || reason != "SIZE_LIMIT" || n > MaxBytes || n < MaxBytes-Snaplen-16 || int64(out.Len()) != n || ValidatePCAP(out.Bytes()) != nil {
		t.Fatalf("invalid 5 MiB boundary: bytes=%d reason=%s err=%v", n, reason, err)
	}
}
func TestCaptureLimitsAndShutdown(t *testing.T) {
	t.Run("size", func(t *testing.T) {
		m := fakeManager(t, "stream")
		m.MaxBytes = 64
		s, err := m.Start(context.Background(), testCommand())
		if err != nil {
			t.Fatal(err)
		}
		a, err := s.Stop()
		if err != nil || a.Size > 64 || a.Packets != 1 || a.StopReason != "SIZE_LIMIT" {
			t.Fatalf("%+v %v", a, err)
		}
		info, _ := os.Stat(a.Path)
		if info.Mode().Perm() != 0600 {
			t.Fatal(info.Mode())
		}
	})
	t.Run("time", func(t *testing.T) {
		m := fakeManager(t, "idle")
		m.MaxDuration = time.Second
		start := time.Now()
		s, err := m.Start(context.Background(), testCommand())
		if err != nil {
			t.Fatal(err)
		}
		<-s.Done
		a, err := s.Stop()
		if err != nil || a.StopReason != "TIME_LIMIT" || time.Since(start) > 5*time.Second {
			t.Fatalf("%+v %v", a, err)
		}
	})
	t.Run("cancel", func(t *testing.T) {
		m := fakeManager(t, "idle")
		ctx, cancel := context.WithCancel(context.Background())
		s, err := m.Start(ctx, testCommand())
		if err != nil {
			cancel()
			t.Fatal(err)
		}
		cancel()
		a, err := s.Stop()
		if err != nil || a.StopReason != "COMMAND_CANCELED" {
			t.Fatalf("%+v %v", a, err)
		}
		second, e := m.Start(context.Background(), testCommand())
		if e != nil {
			t.Fatal("previous helper not reaped", e)
		}
		second.Stop()
	})
}
func TestCaptureRejections(t *testing.T) {
	m := fakeManager(t, "denied")
	if _, err := m.Start(context.Background(), testCommand()); err == nil || err.Error() != "CAPTURE_PERMISSION_DENIED" {
		t.Fatal(err)
	}
	files, _ := os.ReadDir(m.Directory)
	if len(files) != 0 {
		t.Fatal("failed capture left a file")
	}
	if _, err := New(t.TempDir(), m.Helper, "any"); err == nil {
		t.Fatal("accepted all-interface capture")
	}
	c := testCommand()
	c.TargetIP = "1.1.1.1"
	if _, err := m.Start(context.Background(), c); err == nil {
		t.Fatal("public target")
	}
	if err := os.Truncate(filepath.Join(m.Directory, "quota.pcap"), MaxStoredBytes); err == nil {
		t.Fatal("unexpected existing quota file")
	}
	f, err := os.Create(filepath.Join(m.Directory, "quota.pcap"))
	if err != nil {
		t.Fatal(err)
	}
	f.Truncate(MaxStoredBytes)
	f.Close()
	if _, err = m.Start(context.Background(), testCommand()); err == nil || err.Error() != "CAPTURE_STORAGE_QUOTA" {
		t.Fatal(err)
	}
}
func TestRealLibpcapLoopback(t *testing.T) {
	helper := os.Getenv("NG_EDGE_CAPTURE_HELPER")
	if helper == "" {
		t.Skip("set NG_EDGE_CAPTURE_HELPER to the least-privileged tcpdump executable")
	}
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	other, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer other.Close()
	port := listener.Addr().(*net.TCPAddr).Port
	unrelated, err := net.Listen("tcp", net.JoinHostPort("127.0.0.2", fmt.Sprint(port)))
	if err != nil {
		t.Fatal(err)
	}
	defer unrelated.Close()
	udp, err := net.ListenPacket("udp", listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	defer udp.Close()
	for _, l := range []net.Listener{listener, other, unrelated} {
		go func(l net.Listener) {
			for {
				c, e := l.Accept()
				if e != nil {
					return
				}
				io.Copy(io.Discard, c)
				c.Close()
			}
		}(l)
	}
	m, err := New(filepath.Join(t.TempDir(), "pcaps"), helper, "lo")
	if err != nil {
		t.Fatal(err)
	}
	c := testCommand()
	c.Port = &port
	s, err := m.Start(context.Background(), c)
	if err != nil {
		t.Fatal(err)
	}
	for _, l := range []net.Listener{listener, other} {
		conn, e := net.Dial("tcp", l.Addr().String())
		if e != nil {
			t.Fatal(e)
		}
		conn.Write([]byte("edge acceptance"))
		conn.Close()
	}
	dialer := net.Dialer{LocalAddr: &net.TCPAddr{IP: net.ParseIP("127.0.0.3")}}
	conn, err := dialer.DialContext(context.Background(), "tcp", unrelated.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	conn.Write([]byte("unrelated target"))
	conn.Close()
	datagram, err := net.Dial("udp", udp.LocalAddr().String())
	if err != nil {
		t.Fatal(err)
	}
	datagram.Write([]byte("unrelated transport"))
	datagram.Close()
	a, err := s.Stop()
	if err != nil || a.Packets == 0 {
		t.Fatalf("capture %+v err=%v", a, err)
	}
	b, err := os.ReadFile(a.Path)
	if err != nil || ValidatePCAP(b) != nil {
		t.Fatal("unreadable PCAP", err)
	}
	// Ask libpcap to select each excluded scope from the finalized file.
	for _, filter := range []string{"tcp port " + fmt.Sprint(other.Addr().(*net.TCPAddr).Port), "host 127.0.0.2", "udp"} {
		output, err := exec.Command(helper, "-nn", "-r", a.Path, filter).Output()
		if err != nil || len(output) != 0 {
			t.Fatalf("BPF leaked %s: %s %v", filter, output, err)
		}
	}
	if dest := os.Getenv("NG_EDGE_TEST_ARTIFACT_DIR"); dest != "" {
		os.MkdirAll(dest, 0700)
		os.WriteFile(filepath.Join(dest, "tcp-authorized.pcap"), b, 0600)
	}
}

func TestRealHelperWithoutPrivileges(t *testing.T) {
	helper := os.Getenv("NG_EDGE_CAPTURE_UNPRIVILEGED_HELPER")
	if helper == "" {
		t.Skip("unprivileged helper not configured")
	}
	m, err := New(filepath.Join(t.TempDir(), "captures"), helper, "lo")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = m.Start(context.Background(), testCommand()); err == nil || err.Error() != "CAPTURE_PERMISSION_DENIED" {
		t.Fatal("missing privileges not diagnosed", err)
	}
}

func TestRealLibpcapTenSecondLimit(t *testing.T) {
	helper := os.Getenv("NG_EDGE_CAPTURE_HELPER")
	if helper == "" {
		t.Skip("set NG_EDGE_CAPTURE_HELPER to check the real ten-second limit")
	}
	m, err := New(filepath.Join(t.TempDir(), "captures"), helper, "lo")
	if err != nil {
		t.Fatal(err)
	}
	start := time.Now()
	s, err := m.Start(context.Background(), testCommand())
	if err != nil {
		t.Fatal(err)
	}
	defer s.Stop()
	select {
	case <-s.Done:
	case <-time.After(12 * time.Second):
		t.Fatal("capture exceeded ten-second limit plus close budget")
	}
	a, err := s.Stop()
	if err != nil || a.StopReason != "TIME_LIMIT" || time.Since(start) > 12*time.Second {
		t.Fatal(a, err)
	}
	b, err := os.ReadFile(a.Path)
	if err != nil || ValidatePCAP(b) != nil {
		t.Fatal("invalid PCAP after time limit", err)
	}
}

func TestCaptureAcceptsMainLaboratoryRange(t *testing.T) {
	m := fakeManager(t, "idle")
	c := testCommand()
	c.TargetIP = "198.51.100.7"
	s, e := m.Start(context.Background(), c)
	if e != nil {
		t.Fatal(e)
	}
	a, e := s.Stop()
	if e != nil || a.Filter != "host 198.51.100.7 and tcp and (port 8080)" {
		t.Fatal(a, e)
	}
}
