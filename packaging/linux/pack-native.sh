#!/usr/bin/env bash
# Build the Arch-oriented native tar.gz from the release binary (uses system WebKitGTK).
set -euo pipefail

ROOT_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
cd "$ROOT_DIR"

fail() {
  printf 'oblet-native: %s\n' "$*" >&2
  exit 1
}

for cmd in file gzip install ldd mktemp node realpath sha256sum tar; do
  command -v "$cmd" >/dev/null 2>&1 || fail "Required command is missing: $cmd"
done

VERSION=$(node -p "JSON.parse(require('fs').readFileSync('src-tauri/tauri.conf.json','utf8')).version")
BINARY="$ROOT_DIR/src-tauri/target/release/oblet"
[[ -x "$BINARY" ]] || fail "Release binary not found: $BINARY"
[[ -f "$ROOT_DIR/LICENSE" ]] || fail "Repository LICENSE is missing"

MISSING=$(ldd "$BINARY" | grep 'not found' || true)
if [[ -n "$MISSING" ]]; then
  printf 'Missing native runtime libraries:\n%s\n' "$MISSING" >&2
  exit 1
fi

WORK=$(mktemp -d "${TMPDIR:-/tmp}/oblet-native.XXXXXX")
trap 'rm -rf "$WORK"' EXIT
NAME="Oblet-${VERSION}-linux-x86_64"
APP="$WORK/$NAME"

install -Dm 0755 "$BINARY" "$APP/usr/bin/oblet"
install -Dm 0644 "$ROOT_DIR/packaging/linux/oblet-native.desktop" "$APP/oblet.desktop"
install -Dm 0644 "$ROOT_DIR/packaging/linux/oblet-markdown.xml" \
  "$APP/usr/share/mime/packages/oblet-markdown.xml"
install -Dm 0644 "$ROOT_DIR/src-tauri/icons/32x32.png" \
  "$APP/usr/share/icons/hicolor/32x32/apps/oblet.png"
install -Dm 0644 "$ROOT_DIR/src-tauri/icons/128x128.png" \
  "$APP/usr/share/icons/hicolor/128x128/apps/oblet.png"
install -Dm 0644 "$ROOT_DIR/src-tauri/icons/128x128@2x.png" \
  "$APP/usr/share/icons/hicolor/256x256/apps/oblet.png"
install -Dm 0755 "$ROOT_DIR/packaging/linux/install-desktop.sh" "$APP/install-desktop.sh"
install -Dm 0755 "$ROOT_DIR/packaging/linux/uninstall-desktop.sh" "$APP/uninstall-desktop.sh"
install -Dm 0644 "$ROOT_DIR/packaging/linux/NATIVE-README.md" "$APP/README.md"
install -Dm 0644 "$ROOT_DIR/LICENSE" "$APP/LICENSE"

if command -v desktop-file-validate >/dev/null 2>&1; then
  desktop-file-validate "$APP/oblet.desktop"
fi

node .github/collect-licenses.mjs "$APP/licenses"

mkdir -p "$ROOT_DIR/release"
OUT="$ROOT_DIR/release/$NAME.tar.gz"
tar --sort=name --mtime="@${SOURCE_DATE_EPOCH:-0}" \
  --owner=0 --group=0 --numeric-owner \
  -C "$WORK" -cf - "$NAME" | gzip -n >"$OUT"
(
  cd "$ROOT_DIR/release"
  sha256sum "$NAME.tar.gz" >"$NAME.tar.gz.sha256"
  sha256sum -c "$NAME.tar.gz.sha256"
)
tar -tzf "$OUT" >/dev/null
file "$OUT"
ls -lh "$OUT"
