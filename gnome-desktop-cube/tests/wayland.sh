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
id=desktop-cube@tanzhenyu
mkdir -p "$ext/check@local" "$ext/$id" "$XDG_RUNTIME_DIR" "$XDG_CONFIG_HOME"
cp -r *.js metadata.json stylesheet.css src schemas resources "$ext/$id/"
glib-compile-schemas --strict "$ext/$id/schemas"
cp tests/session.js "$ext/check@local/extension.js"
echo '{"uuid":"check@local","name":"Cube tests","description":"Isolated tests","shell-version":["46","47","48","49","50","51"]}' >"$ext/check@local/metadata.json"
gsettings set org.gnome.shell enabled-extensions "['$id', 'check@local']"
gsettings set org.gnome.shell disabled-extensions "['zorin-desktop-cube@zorinos.com']"
gsettings set org.gnome.shell disable-user-extensions false
gsettings set org.gnome.mutter dynamic-workspaces false
gsettings set org.gnome.desktop.wm.preferences num-workspaces 4
timeout -k 2 35 dbus-run-session -- gnome-shell --wayland --headless --no-x11 --sm-disable --force-animations \
  --virtual-monitor 1440x900 --mode=user >"$tmp/shell.log" 2>&1 || tail -20 "$tmp/shell.log"
grep -A3 -E 'CUBE TEST|JS ERROR|Gjs-CRITICAL|Clutter-CRITICAL|uint8|Desktop Cube' "$tmp/shell.log" || true
grep -q 'CUBE TEST PASS' "$tmp/shell.log"
! grep -Eq 'JS ERROR|Gjs-CRITICAL|Clutter-CRITICAL|uint8|CUBE TEST FAIL' "$tmp/shell.log"
