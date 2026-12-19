#!/usr/bin/env bash
# Install an Oblet AppImage or native Linux package directory for the current user.
set -euo pipefail

fail() {
  printf 'oblet-desktop: %s\n' "$*" >&2
  exit 1
}

if (( $# != 1 )); then
  printf 'Usage: %s /path/to/Oblet.AppImage\n' "$0" >&2
  printf '   or: %s /path/to/native-package-directory\n' "$0" >&2
  exit 2
fi

SOURCE=$(realpath "$1" 2>/dev/null) || fail "Package not found: $1"
[[ "$SOURCE" != *'|'* && "$SOURCE" != *'&'* && "$SOURCE" != *'"'* && "$SOURCE" != *$'\n'* ]] || \
  fail "The package path contains unsupported characters"
if [[ -d "$SOURCE" ]]; then
  MODE=native
elif [[ -f "$SOURCE" && -x "$SOURCE" ]]; then
  MODE=appimage
elif [[ -f "$SOURCE" ]]; then
  fail "Make the AppImage executable first: chmod +x '$SOURCE'"
else
  fail "Expected an AppImage or native package directory: $SOURCE"
fi

DATA_HOME=${XDG_DATA_HOME:-"$HOME/.local/share"}
APP_DIR="$DATA_HOME/oblet"
APPIMAGE="$APP_DIR/Oblet.AppImage"
NATIVE_BINARY="$APP_DIR/oblet"
APPLICATIONS="$DATA_HOME/applications"
DESKTOP="$APPLICATIONS/oblet.desktop"
MIME_PACKAGES="$DATA_HOME/mime/packages"
PREVIOUS_DEFAULT="$APP_DIR/previous-markdown-default"

for cmd in find install mktemp realpath sed xdg-mime; do
  command -v "$cmd" >/dev/null 2>&1 || fail "Required command is missing: $cmd"
done

TMP=$(mktemp -d "${TMPDIR:-/tmp}/oblet-desktop.XXXXXX")
trap 'rm -rf "$TMP"' EXIT

if [[ "$MODE" == appimage ]]; then
  (
    cd "$TMP"
    "$SOURCE" --appimage-extract >/dev/null
  )
  ROOT="$TMP/squashfs-root"
else
  ROOT="$SOURCE"
  [[ -x "$ROOT/usr/bin/oblet" ]] || fail "Native package has no executable usr/bin/oblet"
fi

DESKTOP_SOURCE=$(find "$ROOT" -maxdepth 1 -name '*.desktop' -print -quit)
[[ -n "$DESKTOP_SOURCE" ]] || fail "The package has no desktop entry"
[[ -f "$ROOT/usr/share/mime/packages/oblet-markdown.xml" ]] || \
  fail "The package has no Oblet Markdown MIME definition"
grep -q '^MimeType=.*text/markdown' "$DESKTOP_SOURCE" || \
  fail "The package desktop entry does not declare text/markdown"

mkdir -p "$APP_DIR" "$APPLICATIONS" "$MIME_PACKAGES"
if [[ ! -f "$PREVIOUS_DEFAULT" ]]; then
  xdg-mime query default text/markdown >"$PREVIOUS_DEFAULT" 2>/dev/null || true
fi

# Replace through rename so updates never leave a partially written executable.
if [[ "$MODE" == appimage ]]; then
  EXECUTABLE="$APPIMAGE"
  if [[ "$SOURCE" != "$APPIMAGE" ]]; then
    install -m 0755 "$SOURCE" "$APP_DIR/.Oblet.AppImage.tmp"
    mv -f "$APP_DIR/.Oblet.AppImage.tmp" "$APPIMAGE"
  fi
  rm -f "$NATIVE_BINARY"
else
  EXECUTABLE="$NATIVE_BINARY"
  if [[ "$ROOT/usr/bin/oblet" != "$NATIVE_BINARY" ]]; then
    install -m 0755 "$ROOT/usr/bin/oblet" "$APP_DIR/.oblet.tmp"
    mv -f "$APP_DIR/.oblet.tmp" "$NATIVE_BINARY"
  fi
  rm -f "$APPIMAGE"
fi

# Installed launches must use the stable per-user executable path.
sed "s|^Exec=.*|Exec=\"$EXECUTABLE\" %F|" "$DESKTOP_SOURCE" >"$DESKTOP"
if command -v desktop-file-validate >/dev/null 2>&1; then
  desktop-file-validate "$DESKTOP"
fi

for size in 32x32 128x128 256x256; do
  icon="$ROOT/usr/share/icons/hicolor/$size/apps/oblet.png"
  if [[ -f "$icon" ]]; then
    install -Dm 0644 "$icon" "$DATA_HOME/icons/hicolor/$size/apps/oblet.png"
  fi
done
# Tauri names the 256px source 256x256@2 for HiDPI installations.
hires_icon="$ROOT/usr/share/icons/hicolor/256x256@2/apps/oblet.png"
if [[ -f "$hires_icon" ]]; then
  install -Dm 0644 "$hires_icon" "$DATA_HOME/icons/hicolor/256x256/apps/oblet.png"
fi
install -m 0644 "$ROOT/usr/share/mime/packages/oblet-markdown.xml" \
  "$MIME_PACKAGES/oblet-markdown.xml"

if command -v update-mime-database >/dev/null 2>&1; then
  update-mime-database "$DATA_HOME/mime"
fi
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$APPLICATIONS"
fi
xdg-mime default oblet.desktop text/markdown

printf 'Installed: %s\n' "$EXECUTABLE"
printf 'Desktop:   %s\n' "$DESKTOP"
printf 'Markdown:  %s\n' "$(xdg-mime query default text/markdown)"
printf 'Settings are stored under XDG_CONFIG_HOME and are not changed by this installer.\n'
