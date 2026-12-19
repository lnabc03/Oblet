#!/usr/bin/env bash
# Remove Oblet desktop integration while preserving documents and settings.
set -euo pipefail

DATA_HOME=${XDG_DATA_HOME:-"$HOME/.local/share"}
CONFIG_HOME=${XDG_CONFIG_HOME:-"$HOME/.config"}
APP_DIR="$DATA_HOME/oblet"
APPIMAGE="$APP_DIR/Oblet.AppImage"
NATIVE_BINARY="$APP_DIR/oblet"
APPLICATIONS="$DATA_HOME/applications"
DESKTOP="$APPLICATIONS/oblet.desktop"
MIME_XML="$DATA_HOME/mime/packages/oblet-markdown.xml"
PREVIOUS_DEFAULT="$APP_DIR/previous-markdown-default"

if command -v xdg-mime >/dev/null 2>&1; then
  current=$(xdg-mime query default text/markdown 2>/dev/null || true)
  previous=$(cat "$PREVIOUS_DEFAULT" 2>/dev/null || true)
  if [[ "$current" == "oblet.desktop" ]]; then
    if [[ -n "$previous" && "$previous" != "oblet.desktop" ]]; then
      xdg-mime default "$previous" text/markdown
    elif command -v sed >/dev/null 2>&1; then
      # xdg-mime has no "unset default" operation. If Oblet was installed with no
      # previous default, remove only its entry instead of leaving a dangling one.
      for mimeapps in "$CONFIG_HOME/mimeapps.list" "$APPLICATIONS/mimeapps.list"; do
        [[ -f "$mimeapps" ]] || continue
        sed -i \
          -e '/^text\/markdown=oblet\.desktop;*[[:space:]]*$/d' \
          -e 's/^\(text\/markdown=\)oblet\.desktop;\+\(.*\)$/\1\2/' \
          "$mimeapps"
      done
    fi
  fi
fi

rm -f "$DESKTOP" "$MIME_XML" "$APPIMAGE" "$NATIVE_BINARY" "$PREVIOUS_DEFAULT"
for size in 32x32 128x128 256x256; do
  rm -f "$DATA_HOME/icons/hicolor/$size/apps/oblet.png"
done
rmdir "$APP_DIR" 2>/dev/null || true

if command -v update-mime-database >/dev/null 2>&1; then
  update-mime-database "$DATA_HOME/mime"
fi
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$APPLICATIONS"
fi

printf 'Oblet desktop integration removed. Documents and settings were preserved.\n'
