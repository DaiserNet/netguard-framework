#!/bin/sh
set -eu

# Run from any directory; GO may point to a provisioned toolchain.
cd "$(dirname "$0")/.."
GO=${GO:-go}
build_dir=${NG_EDGE_BUILD_DIR:-"$(mktemp -d)"}
mkdir -p "$build_dir"
if [ -z "${NG_EDGE_BUILD_DIR:-}" ]; then trap 'rm -rf "$build_dir"' EXIT HUP INT TERM; fi

"$GO" version
"$GO" test -count=1 -p=1 ./...
"$GO" vet ./...
"$GO" build -o "$build_dir/ng-edge-linux-amd64" .
"$build_dir/ng-edge-linux-amd64" --version
"$build_dir/ng-edge-linux-amd64" --config=config.example.json --check-config
"$build_dir/ng-edge-linux-amd64" --run-for=100ms
CGO_ENABLED=0 GOOS=linux GOARCH=arm64 GOARM64=v8.0 "$GO" build -o "$build_dir/ng-edge-linux-arm64" .
sha256sum "$build_dir/ng-edge-linux-amd64" "$build_dir/ng-edge-linux-arm64"
