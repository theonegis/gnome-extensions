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
id=unified-window-buttons@tanzhenyu
mkdir -p "$ext/check@local" "$ext/$id" "$XDG_RUNTIME_DIR" "$XDG_CONFIG_HOME" "$XDG_DATA_HOME/applications"
unzip -q "dist/$id.shell-extension.zip" -d "$ext/$id"
glib-compile-schemas --strict "$ext/$id/schemas"
cp tests/session.js "$ext/check@local/extension.js"
cp tests/probe.py "$HOME/"
printf '[Desktop Entry]\nName=Sample\nExec=/usr/bin/true\nType=Application\n' > "$XDG_DATA_HOME/applications/uwb-sample.desktop"
echo '{"uuid":"check@local","name":"UWB test","description":"Isolated test","shell-version":["46"]}' > "$ext/check@local/metadata.json"
gsettings set org.gnome.shell enabled-extensions "['$id', 'check@local']"
gsettings set org.gnome.shell disable-user-extensions false
gsettings set org.gnome.desktop.interface scaling-factor 1
gsettings set org.gnome.desktop.wm.preferences button-layout 'appmenu:minimize,maximize,close'
timeout -k 2 32 dbus-run-session -- gnome-shell --wayland --headless --no-x11 --sm-disable \
    --virtual-monitor 1440x900 --mode=user > "$tmp/shell.log" 2>&1 || tail -20 "$tmp/shell.log"
grep -E 'UWB|Unified Window|Traceback|Gdk-CRITICAL|JS ERROR|Clutter-CRITICAL|Gjs-CRITICAL' "$tmp/shell.log"
grep -q 'UWB done' "$tmp/shell.log"
! grep -Eq 'UWB FAIL|UWB native click|Traceback|Gdk-CRITICAL|JS ERROR|Clutter-CRITICAL|Gjs-CRITICAL' "$tmp/shell.log"
