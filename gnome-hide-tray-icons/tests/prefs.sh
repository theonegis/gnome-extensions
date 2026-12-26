#!/usr/bin/env bash
# Run preferences in an isolated GTK process, outside the Shell prefs service.
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
export XDG_DATA_HOME="$tmp/data" GSETTINGS_BACKEND=memory GSETTINGS_SCHEMA_DIR="$tmp/schemas"
mkdir -p "$XDG_DATA_HOME/applications"
for id in TrayOne TrayTwo; do
    printf '[Desktop Entry]\nName=%s\nType=Application\nExec=/usr/bin/true\n' "$id" > "$XDG_DATA_HOME/applications/$id.desktop"
done
cp -R indicator schemas trayApps.js tests/prefs.js "$tmp/"
sed -i '/^import {gettext as _}/cconst _ = text => text;' "$tmp"/indicator/preferences/*.js
glib-compile-schemas --strict "$tmp/schemas"
sed '/^import {ExtensionPreferences,/c\class ExtensionPreferences {} const _ = text => text;' prefs.js > "$tmp/ui.js"
GDK_BACKEND=x11 GIO_USE_VFS=local GTK_A11Y=none xvfb-run -a env DBUS_SESSION_BUS_ADDRESS=disabled: gjs -m "$tmp/prefs.js"
