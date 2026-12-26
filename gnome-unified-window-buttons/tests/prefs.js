// SPDX-License-Identifier: GPL-3.0-or-later
import Adw from 'gi://Adw?version=1';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';

import {installedApps} from '../apps.js';

function assert(ok, message) {
    if (!ok)
        throw Error(message);
}

function* children(widget) {
    for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
        yield child;
        yield* children(child);
    }
}

assert(GLib.getenv('GSETTINGS_BACKEND') === 'memory', 'Use make test-prefs');
Adw.init();
const {fillPicker} = await import('../appPicker.js');
const settings = new Gio.Settings({schema_id: 'org.gnome.shell.extensions.unified-window-buttons'});
const window = new Adw.PreferencesWindow();
fillPicker(window, settings);
const widgets = [...children(window)];
const rows = widgets.filter(w => w instanceof Adw.SwitchRow);
const search = widgets.find(w => w instanceof Gtk.SearchEntry);
const apps = installedApps().map(group => group.app);
assert(rows.length === apps.length, 'One row per installed GUI application');
const titles = rows.map(row => row.title);
assert(settings.get_strv('enabled-apps').length === 0 && rows.every(r => !r.active), 'Default must be opt-in');
assert(new Set(titles.map(t => t.trim().toLowerCase())).size === rows.length, 'Duplicate app names');
assert(JSON.stringify(titles.sort()) === JSON.stringify(apps.map(a => a.get_display_name()).sort()),
    'App names must come directly from the system');
const app = apps.find(a => a.get_id() === 'chatgpt.desktop') ?? apps[0];
const row = rows.find(r => r.title === app.get_display_name());
search.text = row.title.toLowerCase();
search.emit('search-changed');
assert(row.visible && rows.every(r => !r.visible || r.title.toLowerCase().includes(search.text)),
    'Filtering failed');
const before = settings.get_strv('enabled-apps');
row.active = !row.active;
assert(settings.get_strv('enabled-apps').includes(app.get_id()) !== before.includes(app.get_id()),
    'Switch did not update settings');
settings.set_strv('enabled-apps', before);
assert(row.active === before.includes(app.get_id()), 'External settings change did not update row');
print(rows.length, 'unique GUI applications, all off by default');
window.close();
