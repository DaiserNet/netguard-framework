package presence

import (
	"context"
	"os"
	"path/filepath"
	"runtime"
	"sync"
	"testing"
)

func TestIdentityPersistsAndRejectsReplacement(t *testing.T) {
	path := filepath.Join(t.TempDir(), "state", "node-id")
	id, created, err := EnsureIdentity(path, "NG-EDGE-DEV")
	if err != nil || !created || id != "NG-EDGE-DEV" {
		t.Fatalf("create: %s %t %v", id, created, err)
	}
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	id, created, err = EnsureIdentity(path, "NG-EDGE-DEV")
	if err != nil || created || id != "NG-EDGE-DEV" {
		t.Fatal("identity not reused")
	}
	after, _ := os.Stat(path)
	if !after.ModTime().Equal(info.ModTime()) {
		t.Fatal("identity was rewritten")
	}
	if _, _, err := EnsureIdentity(path, "OTHER-NODE"); err == nil || err.Error() != "IDENTITY_PROVISIONING_MISMATCH" {
		t.Fatal("different provisioned identity accepted")
	}
	data, err := os.ReadFile(path)
	if err != nil || string(data) != "NG-EDGE-DEV\n" {
		t.Fatal("original identity modified")
	}
}

func TestIdentityConcurrentInitialization(t *testing.T) {
	path := filepath.Join(t.TempDir(), "node-id")
	var wg sync.WaitGroup
	errors := make(chan error, 12)
	for i := 0; i < 12; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			id, _, err := EnsureIdentity(path, "NG-EDGE-DEV")
			if err != nil {
				errors <- err
			} else if id != "NG-EDGE-DEV" {
				t.Error("identity changed")
			}
		}()
	}
	wg.Wait()
	close(errors)
	for err := range errors {
		t.Fatal(err)
	}
	files, err := filepath.Glob(filepath.Join(filepath.Dir(path), ".ng-edge-identity-*"))
	if err != nil || len(files) != 0 {
		t.Fatal("temporary identity files leaked")
	}
}

func TestIdentityCorruptionAndPermissions(t *testing.T) {
	for _, content := range []string{"", "bad/name\n", "NG-EDGE-DEV\nextra", string(make([]byte, 80))} {
		path := filepath.Join(t.TempDir(), "node-id")
		if err := os.WriteFile(path, []byte(content), 0600); err != nil {
			t.Fatal(err)
		}
		if _, _, err := EnsureIdentity(path, "NG-EDGE-DEV"); err == nil {
			t.Fatal("corrupt identity accepted")
		}
	}
	if runtime.GOOS != "windows" {
		path := filepath.Join(t.TempDir(), "node-id")
		if err := os.WriteFile(path, []byte("NG-EDGE-DEV\n"), 0644); err != nil {
			t.Fatal(err)
		}
		// File creation respects the caller's umask. Set the insecure mode
		// explicitly so this negative case also runs under a private 0077 umask.
		if err := os.Chmod(path, 0644); err != nil {
			t.Fatal(err)
		}
		if _, _, err := EnsureIdentity(path, "NG-EDGE-DEV"); err == nil {
			t.Fatal("publicly readable identity accepted")
		}
	}
}

func TestIPv4Selection(t *testing.T) {
	for _, tc := range []struct {
		name      string
		addresses []string
		want      string
	}{
		{"lab", []string{"fe80::1/64", "192.168.50.254/24"}, "192.168.50.254"},
		{"invalid only", []string{"127.0.0.1/8", "169.254.2.3/16", "0.0.0.0/32", "::1/128"}, ""},
		{"ambiguous", []string{"192.168.50.10/24", "192.168.1.113/24"}, ""},
		{"duplicate", []string{"192.168.50.254/24", "192.168.50.254/24"}, "192.168.50.254"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got, err := selectIPv4(tc.addresses)
			if (err != nil) != (tc.want == "") || got != tc.want {
				t.Fatalf("got %s %v", got, err)
			}
		})
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := InterfaceIPv4(ctx, "not-used"); err != context.Canceled {
		t.Fatal("cancel ignored")
	}
}
