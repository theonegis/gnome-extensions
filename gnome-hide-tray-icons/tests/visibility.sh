#!/usr/bin/env bash
# Exercise the actual GNOME panel in an isolated Wayland session.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
export HOME="$tmp" XDG_RUNTIME_DIR="$tmp/run" XDG_CONFIG_HOME="$tmp/config"
export XDG_CACHE_HOME="$tmp/cache" XDG_DATA_HOME="$tmp/data" XDG_STATE_HOME="$tmp/state"
export XDG_SESSION_TYPE=wayland XDG_CURRENT_DESKTOP=GNOME GSETTINGS_BACKEND=keyfile
unset DISPLAY WAYLAND_DISPLAY XAUTHORITY DBUS_SESSION_BUS_ADDRESS SESSION_MANAGER
unset GNOME_SHELL_SESSION_MODE XDG_SESSION_ID GDMSESSION DESKTOP_SESSION IBUS_ADDRESS
uuid=hide-tray-icons@tanzhenyu
ext="$XDG_DATA_HOME/gnome-shell/extensions"
mkdir -p "$ext/$uuid" "$ext/check-tray@local" "$XDG_RUNTIME_DIR" "$XDG_CONFIG_HOME"
mkdir -p "$XDG_DATA_HOME/applications"
for name in Skykeep TrayBeta TrayGamma TrayDelta; do
    printf '[Desktop Entry]\nName=%s\nType=Application\nExec=/usr/bin/true\n' "$name" > "$XDG_DATA_HOME/applications/test-$name.desktop"
done
mv "$XDG_DATA_HOME/applications/test-Skykeep.desktop" "$XDG_DATA_HOME/applications/Skykeep.desktop"
if [[ -n "${TRAY_ZIP:-}" ]]; then
    unzip -q "$TRAY_ZIP" -d "$ext/$uuid"
else
    cp -R indicator *.js metadata.json schemas "$ext/$uuid/"
fi
glib-compile-schemas --strict "$ext/$uuid/schemas"
cp tests/visibility.js "$ext/check-tray@local/extension.js"
echo '{"uuid":"check-tray@local","name":"Tray test","description":"Isolated test","shell-version":["46","47","48","49","50","51"]}' > "$ext/check-tray@local/metadata.json"
gsettings set org.gnome.shell enabled-extensions "['$uuid', 'check-tray@local']"
gsettings set org.gnome.shell disable-user-extensions false
gsettings --schemadir "$ext/$uuid/schemas" set org.gnome.shell.extensions.hide-tray-icons hidden-apps "['Skykeep']"
timeout -k 2 30 dbus-run-session -- gnome-shell --wayland --headless --sm-disable \
  --no-x11 --virtual-monitor 1024x768 --mode=user > "$tmp/shell.log" 2>&1 || {
  tail -45 "$tmp/shell.log"
  exit 1
}
grep -A2 -E 'TRAY TEST|JS ERROR|Shell-CRITICAL|Gjs-CRITICAL' "$tmp/shell.log" || true
grep -q 'TRAY TEST PASS' "$tmp/shell.log"
! grep -qE 'JS ERROR|TRAY TEST FAIL|Shell-CRITICAL|Gjs-CRITICAL' "$tmp/shell.log"
