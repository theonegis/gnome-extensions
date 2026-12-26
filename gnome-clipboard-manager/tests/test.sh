#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Launch a private virtual GNOME 46 session. No input goes to the real desktop.
set -euo pipefail
umask 077
ulimit -c 0
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
export HOME="$tmp" XDG_RUNTIME_DIR="$tmp/run" XDG_CONFIG_HOME="$tmp/config"
export XDG_CACHE_HOME="$tmp/cache" XDG_DATA_HOME="$tmp/data" XDG_STATE_HOME="$tmp/state"
export XDG_SESSION_TYPE=wayland XDG_CURRENT_DESKTOP=GNOME GSETTINGS_BACKEND=keyfile
unset DISPLAY WAYLAND_DISPLAY XAUTHORITY DBUS_SESSION_BUS_ADDRESS SESSION_MANAGER
unset GNOME_SHELL_SESSION_MODE XDG_SESSION_ID GDMSESSION DESKTOP_SESSION IBUS_ADDRESS GDK_BACKEND
ext="$XDG_DATA_HOME/gnome-shell/extensions"
id=clipboard-manager@tanzhenyu
mkdir -p "$ext/check@local" "$ext/$id" "$XDG_RUNTIME_DIR" "$XDG_CONFIG_HOME"
cp -r *.js metadata.json schemas "$ext/$id/"
glib-compile-schemas --strict "$ext/$id/schemas"
cp tests/entry.py "$HOME/"
cp tests/check.js "$ext/check@local/extension.js"
echo '{"uuid":"check@local","name":"Tests","description":"Isolated","shell-version":["46"]}' > "$ext/check@local/metadata.json"
gsettings set org.gnome.desktop.input-sources sources "[('xkb','us'),('xkb','de')]"
gsettings set org.gnome.shell enabled-extensions "['$id', 'check@local']"
gsettings set org.gnome.shell disable-user-extensions false
timeout 24 dbus-run-session -- gnome-shell --wayland --headless --no-x11 --sm-disable --virtual-monitor 1440x900 --mode=user >"$tmp/log" 2>&1 || tail -12 "$tmp/log"
grep -E "CLIPTEST|JS ERROR|Gjs-CRITICAL" "$tmp/log" || true
grep -q 'CLIPTEST PASS' "$tmp/log"
! grep -Eq 'JS ERROR|Gjs-CRITICAL|St-CRITICAL' "$tmp/log"
