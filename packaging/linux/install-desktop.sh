#!/usr/bin/env bash
# Install Oblet AppImage and desktop integration for the current user only.
set -euo pipefail

fail() {
  printf 'oblet-desktop: %s\n' "$*" >&2
  exit 1
}

if (( $# != 1 )); then
  printf 'Usage: %s /path/to/Oblet.AppImage\n' "$0" >&2
  exit 2
fi

SOURCE=$(realpath "$1" 2>/dev/null) || fail "AppImage not found: $1"
[[ -f "$SOURCE" ]] || fail "Not a regular file: $SOURCE"
[[ -x "$SOURCE" ]] || fail "Make the AppImage executable first: chmod +x '$SOURCE'"
[[ "$SOURCE" != *'|'* && "$SOURCE" != *'&'* && "$SOURCE" != *'"'* && "$SOURCE" != *$'\n'* ]] || \
  fail "The AppImage path contains unsupported characters"

DATA_HOME=${XDG_DATA_HOME:-"$HOME/.local/share"}
APP_DIR="$DATA_HOME/oblet"
APPIMAGE="$APP_DIR/Oblet.AppImage"
APPLICATIONS="$DATA_HOME/applications"
DESKTOP="$APPLICATIONS/oblet.desktop"
MIME_PACKAGES="$DATA_HOME/mime/packages"
PREVIOUS_DEFAULT="$APP_DIR/previous-markdown-default"

for cmd in find install mktemp realpath sed xdg-mime; do
  command -v "$cmd" >/dev/null 2>&1 || fail "Required command is missing: $cmd"
done

TMP=$(mktemp -d "${TMPDIR:-/tmp}/oblet-desktop.XXXXXX")
trap 'rm -rf "$TMP"' EXIT

(
  cd "$TMP"
  "$SOURCE" --appimage-extract >/dev/null
)
ROOT="$TMP/squashfs-root"
DESKTOP_SOURCE=$(find "$ROOT" -maxdepth 1 -name '*.desktop' -print -quit)
[[ -n "$DESKTOP_SOURCE" ]] || fail "The AppImage has no desktop entry"
[[ -f "$ROOT/usr/share/mime/packages/oblet-markdown.xml" ]] || \
  fail "The AppImage has no Oblet Markdown MIME definition"
grep -q '^MimeType=.*text/markdown' "$DESKTOP_SOURCE" || \
  fail "The AppImage desktop entry does not declare text/markdown"

mkdir -p "$APP_DIR" "$APPLICATIONS" "$MIME_PACKAGES"
if [[ ! -f "$PREVIOUS_DEFAULT" ]]; then
  xdg-mime query default text/markdown >"$PREVIOUS_DEFAULT" 2>/dev/null || true
fi

# Replace through rename so an installed AppImage can be updated without partially written files.
if [[ "$SOURCE" != "$APPIMAGE" ]]; then
  install -m 0755 "$SOURCE" "$APP_DIR/.Oblet.AppImage.tmp"
  mv -f "$APP_DIR/.Oblet.AppImage.tmp" "$APPIMAGE"
fi

# The embedded Exec points to AppRun. Installed launches must use the stable AppImage path.
sed "s|^Exec=.*|Exec=\"$APPIMAGE\" %F|" "$DESKTOP_SOURCE" >"$DESKTOP"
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

printf 'Installed: %s\n' "$APPIMAGE"
printf 'Desktop:   %s\n' "$DESKTOP"
printf 'Markdown:  %s\n' "$(xdg-mime query default text/markdown)"
printf 'Settings are stored under XDG_CONFIG_HOME and are not changed by this installer.\n'
