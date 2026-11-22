// Package upload delivers finalized PCAP files using the existing Backend
// multipart contract. A successful HTTP status alone is not confirmation.
package upload

import (
	"bytes"
	"context"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"mime/multipart"
	"net/http"
	"net/textproto"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"time"

	"netguard/edge/internal/capture"
)

const MIME = "application/vnd.tcpdump.pcap"
const DeliveryTimeout = 30 * time.Second

var uuid = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)
var node = regexp.MustCompile(`^[a-zA-Z0-9_-]{3,50}$`)

type File struct {
	Path, NodeID, ExecutionID string
	Size                      int64
}
type Receipt struct {
	ID          string `json:"id"`
	NodeID      string `json:"nodeId"`
	ExecutionID string `json:"executionId"`
	SHA256      string `json:"sha256Hash"`
	Size        int64  `json:"fileSizeBytes"`
	MIME        string `json:"mimeType"`
	Status      string `json:"status"`
}
type Client struct {
	endpoint, tokenFile string
	http                *http.Client
}

func New(endpoint, tokenFile, caFile string) (*Client, error) {
	u, err := url.Parse(endpoint)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.Path != "/api/v1/evidence/pcap" || u.RawQuery != "" || u.Fragment != "" {
		return nil, errors.New("EVIDENCE_HTTPS_ENDPOINT_REQUIRED")
	}
	t := http.DefaultTransport.(*http.Transport).Clone()
	t.Proxy = nil
	t.TLSClientConfig = &tls.Config{MinVersion: tls.VersionTLS12}
	t.MaxConnsPerHost = 1
	t.MaxIdleConnsPerHost = 1
	if caFile != "" {
		b, e := readRegular(caFile, 256*1024, false)
		if e != nil {
			return nil, errors.New("EVIDENCE_CA_UNREADABLE")
		}
		roots := x509.NewCertPool()
		if !roots.AppendCertsFromPEM(b) {
			return nil, errors.New("EVIDENCE_CA_INVALID")
		}
		t.TLSClientConfig.RootCAs = roots
	}
	c := &Client{endpoint: endpoint, tokenFile: tokenFile, http: &http.Client{Timeout: DeliveryTimeout, Transport: t, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}
	if _, err = c.token(); err != nil {
		t.CloseIdleConnections()
		return nil, err
	}
	return c, nil
}
func (c *Client) Close() { c.http.CloseIdleConnections() }
func readRegular(path string, max int64, private bool) ([]byte, error) {
	before, err := os.Lstat(path)
	if err != nil || !before.Mode().IsRegular() || (private && runtime.GOOS != "windows" && before.Mode().Perm()&0077 != 0) {
		return nil, errors.New("EVIDENCE_FILE_INVALID")
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, errors.New("EVIDENCE_FILE_UNREADABLE")
	}
	defer f.Close()
	after, err := f.Stat()
	if err != nil || !os.SameFile(before, after) {
		return nil, errors.New("EVIDENCE_FILE_CHANGED")
	}
	if after.Size() > max {
		return nil, errors.New("EVIDENCE_FILE_TOO_LARGE")
	}
	b, err := io.ReadAll(io.LimitReader(f, max+1))
	if err != nil {
		return nil, errors.New("EVIDENCE_FILE_READ_FAILED")
	}
	if int64(len(b)) > max {
		return nil, errors.New("EVIDENCE_FILE_TOO_LARGE")
	}
	return b, nil
}
func (c *Client) token() (string, error) {
	b, err := readRegular(c.tokenFile, 8192, true)
	if err != nil {
		return "", errors.New("EVIDENCE_TOKEN_FILE_INVALID")
	}
	s := strings.TrimSuffix(strings.TrimSuffix(string(b), "\n"), "\r")
	if s == "" || strings.ContainsAny(s, " \x00\r\n\t") {
		return "", errors.New("EVIDENCE_TOKEN_INVALID")
	}
	return s, nil
}
func Snapshot(f File) ([]byte, string, error) {
	b, err := readRegular(f.Path, capture.MaxBytes, true)
	if err != nil {
		return nil, "", err
	}
	if len(b) < 24 || int64(len(b)) != f.Size {
		return nil, "", errors.New("EVIDENCE_SIZE_MISMATCH")
	}
	if capture.ValidatePCAP(b) != nil {
		return nil, "", errors.New("EVIDENCE_INVALID_PCAP")
	}
	h := sha256.Sum256(b)
	return b, hex.EncodeToString(h[:]), nil
}
func (c *Client) Send(ctx context.Context, f File) (Receipt, string, error) {
	var receipt Receipt
	if !uuid.MatchString(f.ExecutionID) || !node.MatchString(f.NodeID) {
		return receipt, "", errors.New("EVIDENCE_IDENTITY_INVALID")
	}
	b, hash, err := Snapshot(f)
	if err != nil {
		return receipt, hash, err
	}
	token, err := c.token()
	if err != nil {
		return receipt, hash, err
	}
	var body bytes.Buffer
	w := multipart.NewWriter(&body)
	for _, field := range [][2]string{{"executionId", f.ExecutionID}, {"nodeId", f.NodeID}, {"sha256Hash", hash}, {"fileName", filepath.Base(f.Path)}} {
		if err = w.WriteField(field[0], field[1]); err != nil {
			return receipt, hash, errors.New("EVIDENCE_MULTIPART_FAILED")
		}
	}
	h := make(textproto.MIMEHeader)
	h.Set("Content-Disposition", mime.FormatMediaType("form-data", map[string]string{"name": "file", "filename": filepath.Base(f.Path)}))
	h.Set("Content-Type", MIME)
	h.Set("Content-Length", strconv.FormatInt(f.Size, 10))
	part, err := w.CreatePart(h)
	if err != nil {
		return receipt, hash, errors.New("EVIDENCE_MULTIPART_FAILED")
	}
	if _, err = part.Write(b); err != nil {
		return receipt, hash, errors.New("EVIDENCE_MULTIPART_FAILED")
	}
	if err = w.Close(); err != nil {
		return receipt, hash, errors.New("EVIDENCE_MULTIPART_FAILED")
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.endpoint, &body)
	if err != nil {
		return receipt, hash, errors.New("EVIDENCE_REQUEST_FAILED")
	}
	req.Header.Set("Content-Type", w.FormDataContentType())
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Accept", "application/json")
	resp, err := c.http.Do(req)
	if err != nil {
		if resp != nil && resp.Body != nil {
			resp.Body.Close()
		}
		var cert *tls.CertificateVerificationError
		if errors.As(err, &cert) {
			return receipt, hash, errors.New("EVIDENCE_TLS_VERIFY_FAILED")
		}
		return receipt, hash, errors.New("EVIDENCE_TRANSFER_UNCONFIRMED")
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusCreated {
		io.Copy(io.Discard, io.LimitReader(resp.Body, 16384))
		return receipt, hash, fmt.Errorf("EVIDENCE_HTTP_%d", resp.StatusCode)
	}
	kind, _, err := mime.ParseMediaType(resp.Header.Get("Content-Type"))
	if err != nil || kind != "application/json" {
		return receipt, hash, errors.New("EVIDENCE_RESPONSE_INVALID")
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, 16385))
	if err != nil || len(data) > 16384 || json.Unmarshal(data, &receipt) != nil {
		return Receipt{}, hash, errors.New("EVIDENCE_RESPONSE_INVALID")
	}
	if !uuid.MatchString(receipt.ID) || receipt.NodeID != f.NodeID || receipt.ExecutionID != f.ExecutionID || receipt.SHA256 != hash || receipt.Size != f.Size || receipt.MIME != MIME || receipt.Status != "VERIFIED" {
		return Receipt{}, hash, errors.New("EVIDENCE_CONFIRMATION_MISMATCH")
	}
	return receipt, hash, nil
}
