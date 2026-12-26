// SPDX-License-Identifier: GPL-3.0-or-later
import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {installedApps} from './apps.js';

const chinese = GLib.get_language_names()[0].startsWith('zh');
const label = (zh, en) => chinese ? zh : en;

export function fillPicker(window, settings) {
    const monitor = Gio.AppInfoMonitor.get();
    const page = new Adw.PreferencesPage();
    window.set_default_size(560, 660);
    window.add(page);

    const header = new Adw.PreferencesGroup({
        title: label('已安装的应用', 'Installed apps'),
        description: label('在 Wayland 下，开启后只调整可识别的自绘窗口按钮。关闭后立即恢复原样。',
            'On Wayland, only recognized custom window buttons are styled. Turn an app off to restore its original controls.'),
    });
    const search = new Gtk.SearchEntry({
        placeholder_text: label('搜索应用', 'Search apps'),
    });
    header.add(search);
    page.add(header);
    const defaults = new Set(settings.get_default_value('enabled-apps').deepUnpack());
    const known = new Adw.PreferencesGroup({title: label('默认开启', 'Enabled by default')});
    const others = new Adw.PreferencesGroup({
        title: label('其他应用', 'Other apps'),
        description: label('自动识别右上角的最小化、最大化或还原、关闭按钮。',
            'Detects minimize, maximize or restore, and close controls in the upper right.'),
    });
    page.add(known);
    page.add(others);
    const empty = new Gtk.Label({
        label: label('没有匹配的应用', 'No matching apps'),
        css_classes: ['dim-label'], margin_top: 24,
    });
    header.add(empty);

    const rows = [];
    const filter = () => {
        const query = search.text.trim().toLocaleLowerCase();
        const visible = new Set();
        for (const {row, group} of rows) {
            row.visible = row.title.toLocaleLowerCase().includes(query);
            if (row.visible)
                visible.add(group);
        }
        known.visible = visible.has(known);
        others.visible = visible.has(others);
        empty.visible = !visible.size;
    };
    const sync = () => {
        const enabled = new Set(settings.get_strv('enabled-apps'));
        for (const {id, row} of rows)
            row.active = enabled.has(id);
    };
    const rebuild = () => {
        for (const {row, group} of rows)
            group.remove(row);
        rows.length = 0;
        const apps = installedApps().sort((a, b) =>
            a.get_display_name().localeCompare(b.get_display_name()));
        for (const app of apps) {
            const id = app.get_id();
            const group = defaults.has(id) ? known : others;
            const row = new Adw.SwitchRow({
                title: app.get_display_name(), use_markup: false,
            });
            const icon = app.get_icon() ?? new Gio.ThemedIcon({name: 'application-x-executable'});
            row.add_prefix(new Gtk.Image({gicon: icon, pixel_size: 32}));
            row.connect('notify::active', () => {
                const enabled = new Set(settings.get_strv('enabled-apps'));
                if (row.active === enabled.has(id))
                    return;
                if (row.active)
                    enabled.add(id);
                else
                    enabled.delete(id);
                settings.set_strv('enabled-apps', [...enabled]);
            });
            group.add(row);
            rows.push({id, row, group});
        }
        sync();
        filter();
    };
    search.connect('search-changed', filter);
    const installed = monitor.connect('changed', rebuild);
    const changed = settings.connect('changed::enabled-apps', sync);
    window.connect('close-request', () => {
        monitor.disconnect(installed);
        settings.disconnect(changed);
        return false;
    });
    rebuild();
}
