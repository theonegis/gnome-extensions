// SPDX-License-Identifier: GPL-3.0-or-later
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {installedApps, Selection} from '../apps.js';

function check(value, message) {
    if (!value)
        throw new Error(message);
}

const dir = GLib.dir_make_tmp('uwb-test-XXXXXX');
const files = [];
function entry(id, name, cmd, extra = '') {
    const file = dir + '/' + id + '.desktop';
    GLib.file_set_contents(file,
        '[Desktop Entry]\nType=Application\nName=' + name + '\nExec=' + cmd + '\n' + extra);
    files.push(file);
    const app = Gio.DesktopAppInfo.new_from_filename(file);
    check(app, 'Invalid desktop entry for ' + name);
    return app;
}

try {
    const old = entry('Sample', 'Sample', '/usr/bin/true %F', 'StartupWMClass=org.demo.Sample');
    const current = entry('org.demo.Sample', 'Sample', '/usr/bin/true %U', 'StartupWMClass=org.demo.Sample');
    const other = entry('agenda', 'Sample Calendar', '/usr/bin/true --app calendar');
    const wrapped = entry('editor', 'Editor', '/usr/bin/env -u WAYLAND_DISPLAY /usr/bin/true %U');
    const removed = entry('removed', 'Gone', '/usr/bin/env X=1 /missing/uwb-test-editor');
    const flatpak = entry('flat', 'Gone Flatpak', '/usr/bin/true', 'X-Flatpak=org.example.MissingForUwb');
    const terminal = entry('cli', 'CLI', '/usr/bin/true', 'Terminal=true');
    const hidden = entry('hidden', 'Hidden', '/usr/bin/true', 'NoDisplay=true');
    const stale = entry('stale', 'Stale', '/usr/bin/true');
    GLib.unlink(files.pop());
    const apps = installedApps([old, current, other, wrapped, removed, flatpak, terminal, hidden, stale]);
    check(apps.length === 3, 'Expected only three unique installed GUI apps, got ' + apps.length);
    const sample = apps.find(group => group.app.get_display_name() === 'Sample');
    check(sample.ids.length === 2 && sample.app.get_id() === current.get_id(), 'Lost desktop aliases');
    for (const alias of sample.ids) {
        const selection = new Selection(apps, [alias]);
        for (const id of sample.ids)
            check(selection.match(id, []) === current.get_id(), 'Different switches for aliases');
        check(selection.match(null, ['org.demo.Sample']) === current.get_id(), 'Shared WM class');
        check(!selection.match(other.get_id(), []), 'Merged a different GUI sharing the executable');
    }
    print('Launcher validation, deduplication and alias matching passed');
} finally {
    for (const file of files)
        GLib.unlink(file);
    GLib.rmdir(dir);
}
