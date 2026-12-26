#!/usr/bin/env bash
# Run after npm run github_action. Uses a private Wayland session and settings.
set -eu
umask 077
ulimit -c 0
cd "$(dirname "$0")/.."
test -f _build/extension.js
command -v zenity >/dev/null
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
export HOME="$tmp" XDG_RUNTIME_DIR="$tmp/run" XDG_CONFIG_HOME="$tmp/config"
export XDG_CACHE_HOME="$tmp/cache" XDG_DATA_HOME="$tmp/data" XDG_STATE_HOME="$tmp/state"
export XDG_SESSION_TYPE=wayland XDG_CURRENT_DESKTOP=GNOME GSETTINGS_BACKEND=keyfile
unset DISPLAY WAYLAND_DISPLAY XAUTHORITY DBUS_SESSION_BUS_ADDRESS SESSION_MANAGER
unset GNOME_SHELL_SESSION_MODE XDG_SESSION_ID GDMSESSION DESKTOP_SESSION IBUS_ADDRESS
uuid=rounded-window-corners@yilozt
ext="$XDG_DATA_HOME/gnome-shell/extensions"
mkdir -p "$ext/lifecycle@local" "$XDG_RUNTIME_DIR" "$XDG_CONFIG_HOME"
cp -R _build "$ext/$uuid"
cp tests/lifecycle.js "$ext/lifecycle@local/extension.js"
echo '{"uuid":"lifecycle@local","name":"Lifecycle","description":"Headless test","shell-version":["46","47","48","49","50","51"]}' > "$ext/lifecycle@local/metadata.json"
gsettings set org.gnome.shell enabled-extensions "['$uuid', 'lifecycle@local']"
gsettings set org.gnome.shell disable-user-extensions false
if ! timeout -k 2 40 dbus-run-session -- gnome-shell --wayland --headless --sm-disable \
  --no-x11 --force-animations --virtual-monitor 1366x768 --mode=user > "$tmp/shell.log" 2>&1 ||
  ! grep -q 'RWC PASS' "$tmp/shell.log" ||
  grep -Eq 'JS ERROR|RWC FAIL|Clutter-CRITICAL|Gjs-CRITICAL|size-changed on MetaShapedTexture' "$tmp/shell.log"; then
  tail -80 "$tmp/shell.log"
  exit 1
fi
echo 'RWC PASS'
