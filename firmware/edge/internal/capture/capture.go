// Package capture uses a libpcap-backed tcpdump helper. It never invokes a shell
// and only writes complete PCAP records to a private, bounded local directory.
package capture

import (
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"net/netip"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"

	"netguard/edge/internal/commands"
)

const MaxBytes int64 = 5 * 1024 * 1024
const MaxStoredBytes int64 = 50 * 1024 * 1024
const MaxDuration = 10 * time.Second
const MaxPackets = 1000
const Snaplen = 65535

func ValidatePCAP(data []byte) error {
	n, packets, reason, err := writePCAP(io.Discard, bytes.NewReader(data), MaxBytes, 65535, 1001)
	if err != nil || reason != "" || packets > 1000 || n != int64(len(data)) {
		return errors.New("CAPTURE_INVALID_PCAP")
	}
	return nil
}

type Artifact struct {
	Path        string `json:"-"`
	NodeID      string
	ExecutionID string
	Size        int64
	Packets     int
	Filter      string
	Interface   string
	StopReason  string
}

type Manager struct {
	Directory   string
	Helper      string
	Interface   string
	MaxBytes    int64
	MaxDuration time.Duration
	mu          sync.Mutex
	active      bool
}

func New(directory, helper, interfaceName string) (*Manager, error) {
	if runtime.GOOS != "linux" {
		return nil, errors.New("CAPTURE_REQUIRES_LINUX")
	}
	if interfaceName == "" || interfaceName == "any" || len(interfaceName) > 64 || strings.ContainsAny(interfaceName, "\x00\r\n\t /\\") || strings.HasPrefix(interfaceName, "-") {
		return nil, errors.New("CAPTURE_INTERFACE_INVALID")
	}
	info, err := os.Stat(helper)
	if err != nil || !filepath.IsAbs(helper) || !info.Mode().IsRegular() || info.Mode().Perm()&0111 == 0 || info.Mode().Perm()&0022 != 0 {
		return nil, errors.New("CAPTURE_HELPER_INVALID")
	}
	if err = os.MkdirAll(directory, 0700); err != nil {
		return nil, errors.New("CAPTURE_DIRECTORY_UNWRITABLE")
	}
	info, err = os.Lstat(directory)
	if err != nil || !info.IsDir() || info.Mode().Perm()&0077 != 0 {
		return nil, errors.New("CAPTURE_DIRECTORY_REQUIRES_PRIVATE_DIRECTORY")
	}
	return &Manager{Directory: directory, Helper: helper, Interface: interfaceName, MaxBytes: MaxBytes, MaxDuration: MaxDuration}, nil
}

// Filter constrains target AND transport AND explicit authorized ports. Capture
// options come from local configuration; commands cannot broaden this scope.
func Filter(c commands.Command) string {
	ports := []string{}
	for _, p := range c.Ports() {
		ports = append(ports, "port "+strconv.Itoa(p))
	}
	protocol := "tcp"
	if commands.Canonical(c.Vector) == "DNS_CHECK" {
		protocol = "(udp or tcp)"
	} else if c.Protocol == "UDP" {
		protocol = "udp"
	}
	return fmt.Sprintf("host %s and %s and (%s)", c.TargetIP, protocol, strings.Join(ports, " or "))
}

type diagnostic struct {
	mu    sync.Mutex
	data  []byte
	ready chan struct{}
	once  sync.Once
}

func (d *diagnostic) Write(p []byte) (int, error) {
	d.mu.Lock()
	if len(d.data) < 16384 {
		n := 16384 - len(d.data)
		if n > len(p) {
			n = len(p)
		}
		d.data = append(d.data, p[:n]...)
	}
	ready := bytes.Contains(d.data, []byte("listening on "))
	d.mu.Unlock()
	if ready {
		d.once.Do(func() { close(d.ready) })
	}
	return len(p), nil
}
func (d *diagnostic) permissionDenied() bool {
	d.mu.Lock()
	defer d.mu.Unlock()
	s := strings.ToLower(string(d.data))
	return strings.Contains(s, "permission") || strings.Contains(s, "operation not permitted")
}

type Session struct {
	Done     chan struct{}
	cancel   context.CancelFunc
	ctx      context.Context
	artifact Artifact
	err      error
}

func (m *Manager) Start(parent context.Context, c commands.Command) (*Session, error) {
	if err := parent.Err(); err != nil {
		return nil, errors.New("CAPTURE_CONTEXT_CANCELED")
	}
	ip, err := netip.ParseAddr(c.TargetIP)
	if err != nil || !ip.Is4() || (!ip.IsPrivate() && !ip.IsLoopback()) {
		return nil, errors.New("CAPTURE_TARGET_INVALID")
	}
	// Defense in depth for direct callers, independent of executor admission.
	ipValid := commands.Policy{Targets: []commands.Target{{ID: c.TargetID, IP: c.TargetIP, Ports: c.Ports(), Vectors: commands.Capabilities(), TLSHostnames: []string{c.Parameters.TLSHostname}}}}
	if err := ipValid.Validate(c, c.NodeID, time.Now()); err != nil {
		return nil, errors.New("CAPTURE_COMMAND_INVALID")
	}
	if m.MaxBytes < 24 || m.MaxBytes > MaxBytes || m.MaxDuration <= 0 || m.MaxDuration > MaxDuration {
		return nil, errors.New("CAPTURE_LIMIT_INVALID")
	}
	m.mu.Lock()
	locked := true
	defer func() {
		if locked {
			m.mu.Unlock()
		}
	}()
	if m.active {
		return nil, errors.New("CAPTURE_BUSY")
	}
	directory, err := os.Open(m.Directory)
	if err != nil {
		return nil, errors.New("CAPTURE_DIRECTORY_UNREADABLE")
	}
	entries, err := directory.ReadDir(33)
	directory.Close()
	if err != nil && err != io.EOF {
		return nil, errors.New("CAPTURE_DIRECTORY_UNREADABLE")
	}
	if len(entries) >= 32 {
		return nil, errors.New("CAPTURE_STORAGE_QUOTA")
	}
	var used int64
	for _, entry := range entries {
		info, e := entry.Info()
		if e != nil || !info.Mode().IsRegular() {
			return nil, errors.New("CAPTURE_DIRECTORY_INVALID_ENTRY")
		}
		used += info.Size()
	}
	if used+m.MaxBytes > MaxStoredBytes {
		return nil, errors.New("CAPTURE_STORAGE_QUOTA")
	}
	file, err := os.CreateTemp(m.Directory, c.NodeID+"-"+c.ExecutionID+"-*.pcap")
	if err != nil {
		return nil, errors.New("CAPTURE_FILE_CREATE_FAILED")
	}
	duration := m.MaxDuration
	ctx, cancel := context.WithTimeout(parent, duration)
	s := &Session{Done: make(chan struct{}), cancel: cancel, ctx: ctx, artifact: Artifact{Path: file.Name(), NodeID: c.NodeID, ExecutionID: c.ExecutionID, Interface: m.Interface, Filter: Filter(c)}}
	count, snap := MaxPackets, Snaplen
	cmd := exec.CommandContext(ctx, m.Helper, "-n", "-p", "--immediate-mode", "-U", "-i", m.Interface, "-s", strconv.Itoa(snap), "-c", strconv.Itoa(count), "-w", "-", s.artifact.Filter)
	cmd.Env = append(os.Environ(), "LC_ALL=C", "LANG=C")
	cmd.Cancel = func() error { return cmd.Process.Signal(os.Interrupt) }
	cmd.WaitDelay = time.Second
	d := &diagnostic{ready: make(chan struct{})}
	cmd.Stderr = d
	stdout, err := cmd.StdoutPipe()
	if err == nil {
		err = cmd.Start()
	}
	if err != nil {
		cancel()
		file.Close()
		os.Remove(file.Name())
		return nil, errors.New("CAPTURE_PROCESS_START_FAILED")
	}
	m.active = true
	m.mu.Unlock()
	locked = false
	go func() {
		s.artifact.Size, s.artifact.Packets, s.artifact.StopReason, s.err = writePCAP(file, stdout, m.MaxBytes, snap, count, ctx)
		if s.err != nil || s.artifact.StopReason != "" {
			cancel()
		}
		stdout.Close()
		waitErr := cmd.Wait()
		if d.permissionDenied() {
			s.err = errors.New("CAPTURE_PERMISSION_DENIED")
		}
		if ctx.Err() != nil && s.artifact.Size >= 24 { // cancellation may interrupt a record; never write it partially
			if s.err != nil && errors.Is(s.err, io.ErrUnexpectedEOF) {
				s.err = nil
			}
		}
		if s.err == nil && waitErr != nil && ctx.Err() == nil {
			s.err = errors.New("CAPTURE_PROCESS_FAILED")
		}
		if s.artifact.StopReason == "" {
			switch {
			case errors.Is(parent.Err(), context.Canceled):
				s.artifact.StopReason = "COMMAND_CANCELED"
			case parent.Err() != nil:
				s.artifact.StopReason = "COMMAND_DEADLINE"
			case errors.Is(ctx.Err(), context.DeadlineExceeded):
				s.artifact.StopReason = "TIME_LIMIT"
			case ctx.Err() != nil:
				s.artifact.StopReason = "VECTOR_COMPLETED"
			default:
				s.artifact.StopReason = "PACKET_LIMIT"
			}
		}
		if e := file.Sync(); e != nil && s.err == nil {
			s.err = errors.New("CAPTURE_FILE_SYNC_FAILED")
		}
		if e := file.Close(); e != nil && s.err == nil {
			s.err = errors.New("CAPTURE_FILE_CLOSE_FAILED")
		}
		if s.err != nil {
			os.Remove(file.Name())
		}
		cancel()
		m.mu.Lock()
		m.active = false
		m.mu.Unlock()
		close(s.Done)
	}()
	timer := time.NewTimer(3 * time.Second)
	defer timer.Stop()
	select {
	case <-d.ready:
		return s, nil
	case <-s.Done:
		if s.err != nil {
			return nil, s.err
		}
		select {
		case <-d.ready:
			return s, nil
		default:
			return nil, errors.New("CAPTURE_ENDED_BEFORE_READY")
		}
	case <-timer.C:
		cancel()
		<-s.Done
		return nil, errors.New("CAPTURE_START_TIMEOUT")
	case <-parent.Done():
		cancel()
		<-s.Done
		return nil, errors.New("CAPTURE_CONTEXT_CANCELED")
	}
}

func (s *Session) Stop() (Artifact, error) {
	// Give immediately buffered target packets a bounded drain opportunity on
	// normal completion; the capture context still enforces the absolute limit.
	timer := time.NewTimer(75 * time.Millisecond)
	select {
	case <-s.Done:
		timer.Stop()
	case <-s.ctx.Done():
		timer.Stop()
	case <-timer.C:
	}
	s.cancel()
	<-s.Done
	return s.artifact, s.err
}

// writePCAP keeps whole records only. It accepts classic micro/nanosecond PCAP
// byte orders and caps each allocation at the configured snapshot length.
func writePCAP(dst io.Writer, src io.Reader, max int64, snap, maxPackets int, contexts ...context.Context) (int64, int, string, error) {
	ctx := context.Background()
	if len(contexts) > 0 {
		ctx = contexts[0]
	}
	header := make([]byte, 24)
	if _, err := io.ReadFull(src, header); err != nil {
		return 0, 0, "", err
	}
	var order binary.ByteOrder
	switch string(header[:4]) {
	case "\xd4\xc3\xb2\xa1", "\x4d\x3c\xb2\xa1":
		order = binary.LittleEndian
	case "\xa1\xb2\xc3\xd4", "\xa1\xb2\x3c\x4d":
		order = binary.BigEndian
	default:
		return 0, 0, "", errors.New("CAPTURE_INVALID_PCAP")
	}
	if order.Uint16(header[4:6]) != 2 || order.Uint16(header[6:8]) != 4 || order.Uint32(header[16:20]) == 0 || order.Uint32(header[16:20]) > uint32(snap) {
		return 0, 0, "", errors.New("CAPTURE_INVALID_PCAP")
	}
	if _, err := dst.Write(header); err != nil {
		return 0, 0, "", errors.New("CAPTURE_WRITE_FAILED")
	}
	total := int64(24)
	packets := 0
	for {
		if ctx.Err() != nil {
			return total, packets, "", nil
		}
		record := make([]byte, 16)
		_, err := io.ReadFull(src, record)
		if err == io.EOF {
			return total, packets, "", nil
		}
		if err != nil {
			return total, packets, "", err
		}
		n := order.Uint32(record[8:12])
		if n > uint32(snap) || n > order.Uint32(record[12:16]) {
			return total, packets, "", errors.New("CAPTURE_INVALID_RECORD")
		}
		if total+16+int64(n) > max {
			return total, packets, "SIZE_LIMIT", nil
		}
		packet := make([]byte, int(n))
		if _, err = io.ReadFull(src, packet); err != nil {
			return total, packets, "", err
		}
		if ctx.Err() != nil {
			return total, packets, "", nil
		}
		if _, err = dst.Write(append(record, packet...)); err != nil {
			return total, packets, "", errors.New("CAPTURE_WRITE_FAILED")
		}
		total += 16 + int64(n)
		packets++
		if packets >= maxPackets {
			return total, packets, "PACKET_LIMIT", nil
		}
	}
}
