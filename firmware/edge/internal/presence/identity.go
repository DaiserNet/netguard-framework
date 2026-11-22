// Package presence implements provisioned identity, HTTP registration and heartbeat.
package presence

import (
	"errors"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
)

var nodeIDPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{3,50}$`)

// EnsureIdentity never invents an identity that the broker has not authorized.
// A provisioned ID is published atomically using a same-directory hard link;
// concurrent initializers cannot overwrite an existing identity or read a
// partially written value. A corrupt/mismatched identity fails closed.
func EnsureIdentity(path, provisioned string) (string, bool, error) {
	if !nodeIDPattern.MatchString(provisioned) || path == "" {
		return "", false, errors.New("IDENTITY_CONFIG_INVALID")
	}
	if _, err := os.Lstat(path); err == nil {
		return readIdentity(path, provisioned)
	} else if !errors.Is(err, os.ErrNotExist) {
		return "", false, errors.New("IDENTITY_UNREADABLE")
	}
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0700); err != nil {
		return "", false, errors.New("IDENTITY_DIRECTORY_UNWRITABLE")
	}
	temp, err := os.CreateTemp(dir, ".ng-edge-identity-*")
	if err != nil {
		return "", false, errors.New("IDENTITY_CREATE_FAILED")
	}
	defer os.Remove(temp.Name())
	if _, err = temp.WriteString(provisioned + "\n"); err == nil {
		err = temp.Sync()
	}
	closeErr := temp.Close()
	if err != nil || closeErr != nil {
		return "", false, errors.New("IDENTITY_WRITE_FAILED")
	}
	if err := os.Link(temp.Name(), path); err != nil {
		if errors.Is(err, os.ErrExist) {
			return readIdentity(path, provisioned)
		}
		return "", false, errors.New("IDENTITY_ATOMIC_CREATE_FAILED")
	}
	if runtime.GOOS == "linux" {
		parent, err := os.Open(dir)
		if err != nil {
			return "", false, errors.New("IDENTITY_SYNC_FAILED")
		}
		err = parent.Sync()
		closeErr = parent.Close()
		if err != nil || closeErr != nil {
			return "", false, errors.New("IDENTITY_SYNC_FAILED")
		}
	}
	return provisioned, true, nil
}

func readIdentity(path, provisioned string) (string, bool, error) {
	info, err := os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() {
		return "", false, errors.New("IDENTITY_FILE_INVALID")
	}
	if runtime.GOOS != "windows" && info.Mode().Perm()&0077 != 0 {
		return "", false, errors.New("IDENTITY_FILE_PERMISSIONS_REQUIRE_0600")
	}
	f, err := os.Open(path)
	if err != nil {
		return "", false, errors.New("IDENTITY_UNREADABLE")
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, 65))
	if err != nil || len(data) > 64 {
		return "", false, errors.New("IDENTITY_CORRUPT")
	}
	id := strings.TrimSuffix(string(data), "\n")
	if !nodeIDPattern.MatchString(id) {
		return "", false, errors.New("IDENTITY_CORRUPT")
	}
	if id != provisioned {
		return "", false, errors.New("IDENTITY_PROVISIONING_MISMATCH")
	}
	return id, false, nil
}
