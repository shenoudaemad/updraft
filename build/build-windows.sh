#!/usr/bin/env bash
# Build the Windows build: one self-contained updraft.exe with the shared
# UI and the shared brain embedded.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="$ROOT/dist"
SHELL_DIR="$ROOT/shell/windows"
WEBROOT="$SHELL_DIR/webroot"

echo "==> syncing the shared UI and core into the Windows shell"
rm -rf "$WEBROOT"
mkdir -p "$WEBROOT/core"
cp "$ROOT/ui/index.html" "$ROOT/ui/app.js" "$ROOT/ui/app.css" "$WEBROOT/"
cp "$ROOT/core/updraft-core.js" "$WEBROOT/core/"
echo "    $(ls "$WEBROOT" "$WEBROOT/core" | wc -l) files synced"

mkdir -p "$OUT"
cd "$SHELL_DIR"

echo "==> building updraft.exe (windows/amd64)"
CGO_ENABLED=0 GOOS=windows GOARCH=amd64 go build -trimpath -ldflags "-s -w" -o "$OUT/updraft.exe" .

echo "==> building a Linux binary for local testing"
CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -ldflags "-s -w" -o "$OUT/updraft-linux" .

ls -lh "$OUT/updraft.exe" "$OUT/updraft-linux"
echo "==> done"
