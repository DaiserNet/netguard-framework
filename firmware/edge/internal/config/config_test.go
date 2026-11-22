package config

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestLoad(t *testing.T) {
	defaults, err := Load("")
	if err != nil || defaults != Defaults() {
		t.Fatalf("defaults: %+v, %v", defaults, err)
	}
	for _, tc := range []struct {
		name, content string
		want          Config
		wantError     bool
	}{
		{"empty object", `{}`, Defaults(), false},
		{"partial", `{"logLevel":"debug"}`, Config{LogLevel: "debug", LogFormat: "json"}, false},
		{"resource interval", `{"resourceLogIntervalSeconds":5}`, Config{LogLevel: "info", LogFormat: "json", ResourceLogIntervalSeconds: 5}, false},
		{"resource interval null", `{"resourceLogIntervalSeconds":null}`, Config{}, true},
		{"resource interval too fast", `{"resourceLogIntervalSeconds":1}`, Config{}, true},
		{"resource interval overflow", `{"resourceLogIntervalSeconds":3601}`, Config{}, true},
		{"text", `{"logLevel":"warn","logFormat":"text"}`, Config{LogLevel: "warn", LogFormat: "text"}, false},
		{"malformed", `{`, Config{}, true},
		{"empty file", ``, Config{}, true},
		{"null", `null`, Config{}, true},
		{"array", `[]`, Config{}, true},
		{"unknown field", `{"mqttPassword":"not-a-secret"}`, Config{}, true},
		{"duplicate", `{"logLevel":"info","logLevel":"error"}`, Config{}, true},
		{"bad level", `{"logLevel":"trace"}`, Config{}, true},
		{"empty level", `{"logLevel":""}`, Config{}, true},
		{"bad format", `{"logFormat":"xml"}`, Config{}, true},
		{"null field", `{"logLevel":null}`, Config{}, true},
		{"wrong type", `{"logLevel":3}`, Config{}, true},
		{"nested field", `{"logLevel":{}}`, Config{}, true},
		{"two objects", `{} {}`, Config{}, true},
		{"trailing garbage", `{} trailing`, Config{}, true},
		{"trailing comma", `{"logLevel":"info",}`, Config{}, true},
		{"exact size limit", `{}` + strings.Repeat(" ", MaxFileBytes-2), Defaults(), false},
		{"too large", `{}` + strings.Repeat(" ", MaxFileBytes-1), Config{}, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "config.json")
			if err := os.WriteFile(path, []byte(tc.content), 0600); err != nil {
				t.Fatal(err)
			}
			got, err := Load(path)
			if (err != nil) != tc.wantError || got != tc.want {
				t.Fatalf("got %+v, %v; want %+v, error=%v", got, err, tc.want, tc.wantError)
			}
			if err != nil && strings.Contains(err.Error(), "not-a-secret") {
				t.Fatal("configuration value leaked into error")
			}
		})
	}
	if _, err := Load(filepath.Join(t.TempDir(), "missing.json")); err == nil {
		t.Fatal("explicit missing configuration accepted")
	}
	if _, err := Load(t.TempDir()); err == nil {
		t.Fatal("directory accepted as configuration")
	}
}
