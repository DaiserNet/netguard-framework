// Package delivery implements a bounded, crash-recoverable audit outbox.
// MQTT acknowledgement is a broker acknowledgement, not a Backend DB receipt.
package delivery

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"sync"
	"time"

	"netguard/edge/internal/commands"
	"netguard/edge/internal/upload"
	"netguard/edge/internal/vectors"
)

const MaxRecordBytes = 8 * 1024 * 1024
const MetadataReserve = 128 * 1024
const Retention = 24 * time.Hour

var ErrFull = errors.New("OUTBOX_CAPACITY_REACHED")
var idPattern = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)
var nodePattern = regexp.MustCompile(`^[A-Za-z0-9_-]{3,50}$`)

type Options struct {
	Directory        string
	NodeID           string
	MaxBytes         int64
	MaxEntries       int
	MaxPending       int
	Evidence         bool
	CaptureDirectory string
}

type Message struct {
	Topic   string          `json:"topic"`
	Payload json.RawMessage `json:"payload"`
}

type Evidence struct {
	Source  string          `json:"source"`
	Size    int64           `json:"size"`
	SHA256  string          `json:"sha256"`
	Data    []byte          `json:"data,omitempty"`
	Receipt *upload.Receipt `json:"receipt,omitempty"`
	Failure string          `json:"failure,omitempty"`
}

type record struct {
	ExecutionID string            `json:"executionId"`
	Command     *commands.Command `json:"command,omitempty"`
	Digest      string            `json:"commandDigest,omitempty"`
	Accepted    bool              `json:"accepted"`
	Started     bool              `json:"started"`
	Finished    bool              `json:"finished"`
	Events      []Message         `json:"events,omitempty"`
	Cursor      int               `json:"cursor"`
	Final       *Message          `json:"final,omitempty"`
	Evidence    *Evidence         `json:"evidence,omitempty"`
	FinalAck    bool              `json:"finalAck"`
	Delivered   bool              `json:"delivered"`
	CreatedAt   time.Time         `json:"createdAt"`
	RetainUntil time.Time         `json:"retainUntil"`
	Attempts    int               `json:"attempts"`
	NextAttempt time.Time         `json:"nextAttempt"`
	Blocked     string            `json:"blocked,omitempty"`
	bytes       int64
}

type envelope struct {
	Version int             `json:"version"`
	NodeID  string          `json:"nodeId"`
	SHA256  string          `json:"sha256"`
	Record  json.RawMessage `json:"record"`
}

type Stats struct {
	Entries       int   `json:"entries"`
	Pending       int   `json:"pending"`
	Blocked       int   `json:"blocked"`
	Bytes         int64 `json:"bytes"`
	ReservedBytes int64 `json:"reservedBytes"`
}

type Store struct {
	mu      sync.Mutex
	options Options
	root    *os.Root
	lock    *os.File
	items   map[string]*record
	wake    chan struct{}
	closed  bool
}

func Open(o Options) (*Store, error) {
	if o.MaxBytes == 0 {
		o.MaxBytes = 64 * 1024 * 1024
	}
	if o.MaxEntries == 0 {
		o.MaxEntries = 2048
	}
	if o.MaxPending == 0 {
		o.MaxPending = 64
	}
	if o.Directory == "" || !nodePattern.MatchString(o.NodeID) || o.MaxBytes < MetadataReserve || o.MaxBytes > 1024*1024*1024 || o.MaxEntries < 1 || o.MaxEntries > 8192 || o.MaxPending < 1 || o.MaxPending > o.MaxEntries {
		return nil, errors.New("OUTBOX_CONFIG_INVALID")
	}
	if o.Evidence && o.MaxBytes < MaxRecordBytes {
		return nil, errors.New("OUTBOX_EVIDENCE_RESERVE_REQUIRED")
	}
	if e := os.MkdirAll(o.Directory, 0700); e != nil {
		return nil, errors.New("OUTBOX_DIRECTORY_UNWRITABLE")
	}
	info, e := os.Lstat(o.Directory)
	if e != nil || !info.IsDir() || (runtime.GOOS != "windows" && info.Mode().Perm()&0077 != 0) {
		return nil, errors.New("OUTBOX_DIRECTORY_REQUIRES_PRIVATE_DIRECTORY")
	}
	root, e := os.OpenRoot(o.Directory)
	if e != nil {
		return nil, errors.New("OUTBOX_DIRECTORY_UNREADABLE")
	}
	s := &Store{options: o, root: root, items: map[string]*record{}, wake: make(chan struct{}, 1)}
	if info, err := root.Lstat(".lock"); err == nil && (!info.Mode().IsRegular() || (runtime.GOOS != "windows" && info.Mode().Perm()&0077 != 0)) {
		root.Close()
		return nil, errors.New("OUTBOX_LOCK_INVALID")
	} else if err != nil && !errors.Is(err, os.ErrNotExist) {
		root.Close()
		return nil, errors.New("OUTBOX_LOCK_FAILED")
	}
	f, e := root.OpenFile(".lock", os.O_CREATE|os.O_RDWR, 0600)
	if e != nil {
		root.Close()
		return nil, errors.New("OUTBOX_LOCK_FAILED")
	}
	if e = lockFile(f); e != nil {
		f.Close()
		root.Close()
		return nil, errors.New("OUTBOX_ALREADY_OPEN")
	}
	s.lock = f
	if e = s.load(); e != nil {
		s.Close()
		return nil, e
	}
	return s, nil
}

func (s *Store) reserveBytes() int64 {
	if s.options.Evidence {
		return MaxRecordBytes
	}
	return MetadataReserve
}
func digest(c commands.Command) string {
	b, _ := json.Marshal(c)
	h := sha256.Sum256(b)
	return hex.EncodeToString(h[:])
}
func clone(r *record) *record {
	n := *r
	n.Events = append([]Message(nil), r.Events...)
	if r.Evidence != nil {
		a := *r.Evidence
		n.Evidence = &a
	}
	return &n
}
func encode(node string, r *record) ([]byte, error) {
	b, e := json.Marshal(r)
	if e != nil {
		return nil, e
	}
	h := sha256.Sum256(b)
	return json.Marshal(envelope{1, node, hex.EncodeToString(h[:]), b})
}
func (s *Store) notify() {
	select {
	case s.wake <- struct{}{}:
	default:
	}
}

func (s *Store) statsLocked() Stats {
	v := Stats{Entries: len(s.items)}
	for _, r := range s.items {
		v.Bytes += r.bytes
		if !r.Delivered {
			v.Pending++
			if r.Blocked != "" {
				v.Blocked++
			}
			if !r.Finished {
				v.ReservedBytes += s.reserveBytes() - r.bytes
			}
		}
	}
	return v
}
func (s *Store) Stats() Stats  { s.mu.Lock(); defer s.mu.Unlock(); return s.statsLocked() }
func (s *Store) Pending() bool { return s.Stats().Pending > 0 }

func (s *Store) saveLocked(r *record) error {
	if s.closed {
		return errors.New("OUTBOX_CLOSED")
	}
	b, e := encode(s.options.NodeID, r)
	if e != nil || len(b) > MaxRecordBytes {
		return errors.New("OUTBOX_RECORD_TOO_LARGE")
	}
	stats := s.statsLocked()
	old := s.items[r.ExecutionID]
	oldBytes := int64(0)
	if old != nil {
		oldBytes = old.bytes
	}
	reserved := stats.ReservedBytes
	if old != nil && !old.Delivered && !old.Finished {
		reserved -= s.reserveBytes() - old.bytes
	}
	if !r.Delivered && !r.Finished {
		reserved += s.reserveBytes() - int64(len(b))
	}
	if stats.Bytes-oldBytes+int64(len(b))+reserved > s.options.MaxBytes {
		return ErrFull
	}
	var random [12]byte
	if _, e = rand.Read(random[:]); e != nil {
		return errors.New("OUTBOX_RANDOM_FAILED")
	}
	tmp := ".tmp-" + hex.EncodeToString(random[:])
	f, e := s.root.OpenFile(tmp, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if e != nil {
		return errors.New("OUTBOX_WRITE_FAILED")
	}
	defer s.root.Remove(tmp)
	_, e = f.Write(b)
	if e == nil {
		e = f.Sync()
	}
	closeErr := f.Close()
	if e != nil || closeErr != nil {
		return errors.New("OUTBOX_SYNC_FAILED")
	}
	if e = s.root.Rename(tmp, r.ExecutionID+".json"); e != nil {
		return errors.New("OUTBOX_COMMIT_FAILED")
	}
	if e = s.syncDirectory(); e != nil {
		return e
	}
	r.bytes = int64(len(b))
	s.items[r.ExecutionID] = r
	s.notify()
	return nil
}

func (s *Store) syncDirectory() error {
	if runtime.GOOS == "windows" {
		return nil
	}
	f, e := s.root.Open(".")
	if e != nil {
		return errors.New("OUTBOX_SYNC_FAILED")
	}
	e = f.Sync()
	ce := f.Close()
	if e != nil || ce != nil {
		return errors.New("OUTBOX_SYNC_FAILED")
	}
	return nil
}

func (s *Store) load() error {
	f, e := s.root.Open(".")
	if e != nil {
		return errors.New("OUTBOX_DIRECTORY_UNREADABLE")
	}
	entries, e := f.ReadDir(s.options.MaxEntries + 3)
	f.Close()
	if e != nil && e != io.EOF {
		return errors.New("OUTBOX_DIRECTORY_UNREADABLE")
	}
	if len(entries) > s.options.MaxEntries+2 {
		return errors.New("OUTBOX_ENTRY_LIMIT_EXCEEDED")
	}
	for _, entry := range entries {
		name := entry.Name()
		if name == ".lock" {
			continue
		}
		info, e := entry.Info()
		if e != nil || !info.Mode().IsRegular() || (runtime.GOOS != "windows" && info.Mode().Perm()&0077 != 0) {
			return errors.New("OUTBOX_ENTRY_INVALID")
		}
		if len(name) > 5 && name[:5] == ".tmp-" {
			if e = s.root.Remove(name); e != nil {
				return errors.New("OUTBOX_TEMP_CLEANUP_FAILED")
			}
			continue
		}
		if len(name) != 41 || name[36:] != ".json" || !idPattern.MatchString(name[:36]) || info.Size() > MaxRecordBytes {
			return errors.New("OUTBOX_ENTRY_INVALID")
		}
		file, e := s.root.Open(name)
		if e != nil {
			return errors.New("OUTBOX_RECORD_UNREADABLE")
		}
		b, e := io.ReadAll(io.LimitReader(file, MaxRecordBytes+1))
		file.Close()
		if e != nil || len(b) > MaxRecordBytes {
			return errors.New("OUTBOX_RECORD_UNREADABLE")
		}
		var env envelope
		decoder := json.NewDecoder(bytes.NewReader(b))
		decoder.DisallowUnknownFields()
		if decoder.Decode(&env) != nil || decoder.Decode(new(any)) != io.EOF || env.Version != 1 || env.NodeID != s.options.NodeID {
			return errors.New("OUTBOX_RECORD_CORRUPT")
		}
		h := sha256.Sum256(env.Record)
		if env.SHA256 != hex.EncodeToString(h[:]) {
			return errors.New("OUTBOX_CHECKSUM_MISMATCH")
		}
		var r record
		// Record is private disk state, not a command. Optional fields may be null.
		dec := json.NewDecoder(bytes.NewReader(env.Record))
		dec.DisallowUnknownFields()
		if dec.Decode(&r) != nil || r.ExecutionID != name[:36] || r.Cursor < 0 || r.Cursor > len(r.Events) || r.CreatedAt.IsZero() || r.RetainUntil.IsZero() {
			return errors.New("OUTBOX_RECORD_CORRUPT")
		}
		if r.Accepted && (r.Command == nil || r.Command.NodeID != s.options.NodeID || r.Command.ExecutionID != r.ExecutionID || r.Digest != digest(*r.Command)) {
			return errors.New("OUTBOX_RECORD_CORRUPT")
		}
		if len(r.Events) > 4 {
			return errors.New("OUTBOX_RECORD_CORRUPT")
		}
		for _, m := range r.Events {
			if !s.validMessage(m, r.ExecutionID) {
				return errors.New("OUTBOX_RECORD_CORRUPT")
			}
		}
		if r.Final != nil && !s.validMessage(*r.Final, r.ExecutionID) {
			return errors.New("OUTBOX_RECORD_CORRUPT")
		}
		if a := r.Evidence; a != nil && a.Receipt == nil && a.Failure == "" {
			if int64(len(a.Data)) != a.Size || a.Size < 24 || a.Size > 5*1024*1024 {
				return errors.New("OUTBOX_EVIDENCE_CORRUPT")
			}
			h := sha256.Sum256(a.Data)
			if a.SHA256 != hex.EncodeToString(h[:]) {
				return errors.New("OUTBOX_EVIDENCE_CORRUPT")
			}
		}
		r.bytes = int64(len(b))
		s.items[r.ExecutionID] = &r
	}
	if v := s.statsLocked(); v.Entries > s.options.MaxEntries || v.Bytes+v.ReservedBytes > s.options.MaxBytes || v.Pending > s.options.MaxPending {
		return errors.New("OUTBOX_CONFIG_BELOW_STORED_USAGE")
	}
	for _, old := range s.items {
		r := clone(old)
		changed := false
		if r.Accepted && !r.Finished {
			payload, _ := json.Marshal(map[string]any{"executionId": r.ExecutionID, "nodeId": s.options.NodeID, "status": "ERROR", "errorCode": "EXECUTION_INTERRUPTED", "timestamp": time.Now().UTC().Format(time.RFC3339Nano)})
			r.Events = append(r.Events, Message{"netguard/nodes/" + s.options.NodeID + "/error", payload})
			r.Finished = true
			changed = true
		}
		// A corrected token/configuration gets one new attempt after restart.
		if r.Blocked != "" {
			r.Blocked = ""
			r.NextAttempt = time.Time{}
			changed = true
		}
		if changed {
			if e = s.saveLocked(r); e != nil {
				return e
			}
		}
	}
	return s.pruneLocked(time.Now())
}

func (s *Store) validMessage(m Message, id string) bool {
	if len(m.Payload) == 0 || len(m.Payload) > commands.MaxPayloadBytes {
		return false
	}
	base := "netguard/nodes/" + s.options.NodeID + "/"
	if m.Topic != base+"result" && m.Topic != base+"error" && m.Topic != base+"telemetry" {
		return false
	}
	var p struct {
		ExecutionID string `json:"executionId"`
		NodeID      string `json:"nodeId"`
	}
	return json.Unmarshal(m.Payload, &p) == nil && p.ExecutionID == id && p.NodeID == s.options.NodeID
}

func (s *Store) pruneLocked(now time.Time) error {
	for id, r := range s.items {
		if r.Delivered && now.After(r.RetainUntil) {
			if e := s.root.Remove(id + ".json"); e != nil {
				return errors.New("OUTBOX_PRUNE_FAILED")
			}
			delete(s.items, id)
		}
	}
	return s.syncDirectory()
}

func (s *Store) Check(c commands.Command) (bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.checkLocked(c)
}
func (s *Store) checkLocked(c commands.Command) (bool, error) {
	if s.closed {
		return false, errors.New("OUTBOX_CLOSED")
	}
	for _, r := range s.items {
		if r.Command != nil && r.Command.Parameters.CommandID == c.Parameters.CommandID && r.ExecutionID != c.ExecutionID {
			return false, errors.New("COMMAND_ID_CONFLICT")
		}
	}
	if r := s.items[c.ExecutionID]; r != nil {
		if !r.Accepted || r.Command == nil {
			return true, nil
		}
		if r.Command.Parameters.CommandID == c.Parameters.CommandID && r.Digest != digest(c) {
			return false, errors.New("COMMAND_ID_CONFLICT")
		}
		return true, nil
	}
	return false, nil
}

func (s *Store) Accept(c commands.Command) error {
	if c.NodeID != s.options.NodeID || !idPattern.MatchString(c.ExecutionID) || !idPattern.MatchString(c.Parameters.CommandID) {
		return errors.New("OUTBOX_COMMAND_INVALID")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if seen, e := s.checkLocked(c); e != nil {
		return e
	} else if seen {
		return errors.New("OUTBOX_COMMAND_ALREADY_ACCEPTED")
	}
	if e := s.pruneLocked(time.Now()); e != nil {
		return e
	}
	v := s.statsLocked()
	if v.Entries >= s.options.MaxEntries || v.Pending >= s.options.MaxPending {
		return ErrFull
	}
	now := time.Now().UTC()
	copy := c
	return s.saveLocked(&record{ExecutionID: c.ExecutionID, Command: &copy, Digest: digest(c), Accepted: true, CreatedAt: now, RetainUntil: now.Add(Retention)})
}

func (s *Store) Begin(c commands.Command) error {
	return s.update(c.ExecutionID, func(r *record) error {
		if r.Started || r.Finished {
			return errors.New("OUTBOX_EXECUTION_ALREADY_STARTED")
		}
		r.Started = true
		return nil
	})
}

func (s *Store) Abort(c commands.Command, code string) error {
	data, _ := json.Marshal(map[string]any{"executionId": c.ExecutionID, "nodeId": s.options.NodeID, "status": "ERROR", "errorCode": code, "vector": c.Vector, "timestamp": time.Now().UTC().Format(time.RFC3339Nano)})
	return s.update(c.ExecutionID, func(r *record) error {
		if r.Finished {
			return nil
		}
		r.Events = append(r.Events, Message{"netguard/nodes/" + s.options.NodeID + "/error", data})
		r.Finished = true
		return nil
	})
}

func (s *Store) update(id string, fn func(*record) error) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	r := s.items[id]
	if r == nil {
		return errors.New("OUTBOX_EXECUTION_UNKNOWN")
	}
	n := clone(r)
	if e := fn(n); e != nil {
		return e
	}
	return s.saveLocked(n)
}

// Publish persists only audit events; heartbeats continue directly to MQTT.
func (s *Store) Publish(ctx context.Context, topic string, payload []byte) error {
	if e := ctx.Err(); e != nil {
		return e
	}
	var p struct {
		ExecutionID string `json:"executionId"`
	}
	if json.Unmarshal(payload, &p) != nil || !idPattern.MatchString(p.ExecutionID) {
		return errors.New("OUTBOX_MESSAGE_INVALID")
	}
	m := Message{topic, append(json.RawMessage(nil), payload...)}
	if !s.validMessage(m, p.ExecutionID) {
		return errors.New("OUTBOX_MESSAGE_INVALID")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	r := s.items[p.ExecutionID]
	if r == nil {
		if e := s.pruneLocked(time.Now()); e != nil {
			return e
		}
		v := s.statsLocked()
		if v.Entries >= s.options.MaxEntries || v.Pending >= s.options.MaxPending {
			return ErrFull
		}
		now := time.Now().UTC()
		r = &record{ExecutionID: p.ExecutionID, Finished: true, CreatedAt: now, RetainUntil: now.Add(Retention)}
	} else {
		// Only Abort may add an error to an admitted execution. A rejected
		// duplicate or a full receive buffer cannot terminate the original job.
		if topic == "netguard/nodes/"+s.options.NodeID+"/error" {
			return nil
		}
		r = clone(r)
	}
	if r.Delivered {
		return nil
	}
	if len(r.Events) >= 4 {
		return errors.New("OUTBOX_EVENT_LIMIT")
	}
	r.Events = append(r.Events, m)
	return s.saveLocked(r)
}

func (s *Store) Complete(c commands.Command, result vectors.Result) error {
	var evidence *Evidence
	if a := result.LocalCapture; a != nil && s.options.Evidence {
		b, h, e := upload.Snapshot(upload.File{Path: a.Path, Size: a.Size, NodeID: c.NodeID, ExecutionID: c.ExecutionID})
		absolute, pathErr := filepath.Abs(a.Path)
		if pathErr != nil {
			return errors.New("OUTBOX_CAPTURE_PATH_INVALID")
		}
		evidence = &Evidence{Source: absolute, Size: a.Size, SHA256: h, Data: b}
		if e != nil {
			evidence.Failure = e.Error()
		}
	}
	result.LocalCapture = nil
	payload, e := json.Marshal(result)
	if e != nil || len(payload) > commands.MaxPayloadBytes {
		return errors.New("OUTBOX_RESULT_TOO_LARGE")
	}
	m := Message{"netguard/nodes/" + s.options.NodeID + "/telemetry", payload}
	if !s.validMessage(m, c.ExecutionID) {
		return errors.New("OUTBOX_MESSAGE_INVALID")
	}
	return s.update(c.ExecutionID, func(r *record) error {
		if r.Finished {
			return errors.New("OUTBOX_EXECUTION_ALREADY_FINISHED")
		}
		r.Final = &m
		r.Evidence = evidence
		r.Finished = true
		return nil
	})
}

func (s *Store) next(now time.Time) (*record, time.Duration) {
	s.mu.Lock()
	defer s.mu.Unlock()
	ids := make([]string, 0, len(s.items))
	for id := range s.items {
		ids = append(ids, id)
	}
	sort.Slice(ids, func(i, j int) bool {
		a, b := s.items[ids[i]], s.items[ids[j]]
		if a.CreatedAt.Equal(b.CreatedAt) {
			return ids[i] < ids[j]
		}
		return a.CreatedAt.Before(b.CreatedAt)
	})
	delay := time.Minute
	for _, id := range ids {
		r := s.items[id]
		if r.Delivered || r.Blocked != "" || (r.Cursor >= len(r.Events) && !r.Finished) {
			continue
		}
		if d := r.NextAttempt.Sub(now); d > 0 {
			if d < delay {
				delay = d
			}
			continue
		}
		return clone(r), 0
	}
	return nil, delay
}

func (s *Store) Close() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return nil
	}
	s.closed = true
	e := s.root.Close()
	ce := s.lock.Close()
	if e != nil || ce != nil {
		return errors.New("OUTBOX_CLOSE_FAILED")
	}
	return nil
}

// CheckDirectory is read-only: --check-config must not recover or drain jobs.
func CheckDirectory(path string) error {
	info, e := os.Lstat(path)
	if errors.Is(e, os.ErrNotExist) {
		return nil
	}
	if e != nil || !info.IsDir() || (runtime.GOOS != "windows" && info.Mode().Perm()&0077 != 0) {
		return errors.New("OUTBOX_DIRECTORY_REQUIRES_PRIVATE_DIRECTORY")
	}
	return nil
}
