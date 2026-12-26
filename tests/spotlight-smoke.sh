#!/usr/bin/env bash
# GNOME Shell integration check in a separate, headless Wayland session.
set -eu
umask 077
ulimit -c 0
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
export HOME="$tmp" XDG_RUNTIME_DIR="$tmp/run" XDG_CONFIG_HOME="$tmp/config"
export XDG_CACHE_HOME="$tmp/cache" XDG_DATA_HOME="$tmp/data" XDG_STATE_HOME="$tmp/state"
export XDG_SESSION_TYPE=wayland XDG_CURRENT_DESKTOP=GNOME GSETTINGS_BACKEND=keyfile
unset DISPLAY WAYLAND_DISPLAY XAUTHORITY DBUS_SESSION_BUS_ADDRESS SESSION_MANAGER
unset GNOME_SHELL_SESSION_MODE XDG_SESSION_ID GDMSESSION DESKTOP_SESSION IBUS_ADDRESS
uuid=search-light@icedman.github.com
ext="$XDG_DATA_HOME/gnome-shell/extensions"
mkdir -p "$ext/$uuid" "$ext/check@local" "$XDG_RUNTIME_DIR" "$XDG_CONFIG_HOME"
mkdir -p "$HOME/Documents/中文 笔记" "$HOME/.private"
mkdir -p "$XDG_DATA_HOME/applications"
printf '[Desktop Entry]\nName=SpotlightProbe\nType=Application\nExec=/usr/bin/true\n' > "$XDG_DATA_HOME/applications/spotlight-probe.desktop"
touch "$HOME/Documents/中文 笔记/Project Brief.pdf" "$HOME/Project Brief.pdf" "$HOME/.private/Project Brief.pdf"
cp -R *.js metadata.json stylesheet.css schemas apps effects ui preferences "$ext/$uuid/"
glib-compile-schemas --strict "$ext/$uuid/schemas"
cp tests/spotlight-smoke.js "$ext/check@local/extension.js"
echo '{"uuid":"check@local","name":"Smoke","description":"Headless test","shell-version":["46","47","48","49","50","51"]}' > "$ext/check@local/metadata.json"
gsettings set org.gnome.shell enabled-extensions "['$uuid', 'check@local']"
gsettings set org.gnome.shell disable-user-extensions false
gsettings set org.gnome.desktop.search-providers disable-external true
gsettings set org.gnome.desktop.input-sources sources "[('xkb','us'), ('xkb','de')]"
gsettings set org.gnome.desktop.wm.keybindings switch-input-source "['<Control>space']"
gsettings --schemadir "$ext/$uuid/schemas" set org.gnome.shell.extensions.search-light shortcut-search "['<Super>space']"
timeout -k 2 35 dbus-run-session -- gnome-shell --wayland --headless --sm-disable \
  --no-x11 --force-animations --virtual-monitor 1366x768 --mode=user > "$tmp/shell.log" 2>&1 || {
  tail -60 "$tmp/shell.log"
  exit 1
}
grep -E 'SPOTLIGHT|JS ERROR|CRITICAL' "$tmp/shell.log" || true
grep -q 'SPOTLIGHT PASS' "$tmp/shell.log"
! grep -qE 'JS ERROR|SPOTLIGHT FAIL' "$tmp/shell.log"
