// Tray Icon Manager preferences. Display installed apps, but match rules
// against the original tray identifiers used by the shell extension.

import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';
import Gio from 'gi://Gio';

import {ExtensionPreferences, gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {addIndicatorPages} from './indicator/prefs.js';
import {TrayHistory, orderedTrayApps, moveApp} from './trayApps.js';

export default class HideTrayIconsPrefs extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        window.set_default_size(560, 560);

        const page = new Adw.PreferencesPage({
            title: _('Tray apps'), icon_name: 'view-list-symbolic',
        });
        window.add(page);
        addIndicatorPages(window, this);

        // ---- group: detected apps --------------------------------------
        this._appsGroup = new Adw.PreferencesGroup({
            title: _('Tray apps'),
            description: _('Top to bottom matches the tray from left to right. Move an app up or down to reorder it. New apps appear on the left. Turn an app off to hide it.'),
        });
        page.add(this._appsGroup);

        // ---- group: advanced manual rule -------------------------------
        const advancedGroup = new Adw.PreferencesGroup({
            title: _('Advanced'),
        });
        page.add(advancedGroup);
        const advanced = new Adw.ExpanderRow({
            title: _('Add a rule manually'),
            subtitle: _('For an app that is not running right now. Use the name shown in its tray tooltip.'),
        });
        advancedGroup.add(advanced);
        const entry = new Gtk.Entry({
            placeholder_text: _('App name, e.g. FlClash'),
            hexpand: true,
            margin_top: 8,
            margin_bottom: 8,
        });
        const addBtn = new Gtk.Button({label: _('Add')});
        addBtn.add_css_class('suggested-action');
        const entryBox = new Gtk.Box({
            orientation: Gtk.Orientation.HORIZONTAL,
            spacing: 8,
            margin_top: 8,
            margin_bottom: 8,
        });
        entryBox.append(entry);
        entryBox.append(addBtn);
        advanced.add_row(new Adw.ActionRow({child: entryBox}));

        this._otherRules = new Adw.ExpanderRow({
            title: _('Other hidden rules'),
            subtitle: _('Saved rules that do not match any listed app.'),
        });
        advancedGroup.add(this._otherRules);
        this._ruleRows = [];

        // ---- group: matching mode --------------------------------------
        const modeGroup = new Adw.PreferencesGroup({
            title: _('Matching mode'),
        });
        page.add(modeGroup);
        const modeModel = new Gtk.StringList();
        modeModel.append(_('Substring (recommended)'));
        modeModel.append(_('Exact'));
        this._modeRow = new Adw.ComboRow({
            title: _('Match rule'),
            subtitle: _('How a rule name is matched against an app.'),
            model: modeModel,
        });
        modeGroup.add(this._modeRow);
        this._modeRow.selected =
            settings.get_string('match-mode') === 'exact' ? 1 : 0;
        this._modeRow.connect('notify::selected', () => {
            settings.set_string('match-mode',
                this._modeRow.selected === 1 ? 'exact' : 'substring');
        });

        const addRule = () => {
            const text = entry.get_text().trim();
            if (!text)
                return;
            const hidden = settings.get_strv('hidden-apps');
            if (!hidden.includes(text))
                hidden.push(text);
            settings.set_strv('hidden-apps', hidden);
            entry.set_text('');
            this._rebuild(settings);
        };
        addBtn.connect('clicked', addRule);
        entry.connect('activate', addRule);

        this._monitor = Gio.AppInfoMonitor.get();
        this._installed = Gio.AppInfo.get_all();
        const monitorId = this._monitor.connect('changed', () => {
            this._installed = Gio.AppInfo.get_all();
            this._rebuild(settings);
        });
        const orderId = settings.connect('changed::tray-order', () => this._rebuild(settings));
        this._appRows = [];   // rows we created, for reliable rebuild clearing
        this._changedId = settings.connect('changed::known-apps', () =>
            this._rebuild(settings));
        this._hiddenId = settings.connect('changed::hidden-apps', () =>
            this._rebuild(settings));
        this._modeId = settings.connect('changed::match-mode', () =>
            this._rebuild(settings));

        window.connect('close-request', () => {
            this._monitor.disconnect(monitorId);
            settings.disconnect(orderId);
            if (this._changedId)
                settings.disconnect(this._changedId);
            if (this._hiddenId)
                settings.disconnect(this._hiddenId);
            if (this._modeId)
                settings.disconnect(this._modeId);
            window.destroy();
        });

        this._rebuild(settings);
    }

    _matches(name, pattern, mode) {
        if (!name || !pattern)
            return false;
        const a = name.toLowerCase(), b = pattern.toLowerCase();
        return mode === 'exact' ? a === b : a.includes(b);
    }

    _rebuild(settings) {
        // Clear only the rows we created. Traversing get_first_child() also
        // hits PreferencesGroup's internal header box, which left stale rows
        // behind and doubled the list on rebuild.
        if (!this._appRows)
            this._appRows = [];
        for (const row of this._appRows) {
            try {
                this._appsGroup.remove(row);
            } catch (e) {}
        }
        this._appRows = [];

        for (const row of this._ruleRows)
            this._otherRules.remove(row);
        this._ruleRows = [];

        const hidden = settings.get_strv('hidden-apps');
        const mode = settings.get_string('match-mode');

        const history = TrayHistory.fromSettings(settings, this._installed);
        const apps = orderedTrayApps(history.apps, settings.get_strv('tray-order'));
        const ids = apps.map(app => app.desktop.get_id());

        if (apps.length === 0) {
            const empty = new Adw.ActionRow({
                title: _('No tray apps detected'),
                subtitle: _('Start an app that shows a tray icon, then reopen this window.'),
            });
            this._appsGroup.add(empty);
            this._appRows.push(empty);
        }

        for (const [i, app] of apps.entries()) {
            const isHidden = hidden.some(p =>
                app.matchNames.some(n => this._matches(n, p, mode)));
            const sw = new Gtk.Switch({
                active: !isHidden,
                valign: Gtk.Align.CENTER,
            });
            const image = new Gtk.Image({
                gicon: app.desktop.get_icon() ?? new Gio.ThemedIcon({name: 'application-x-executable'}),
                pixel_size: 32,
                margin_start: 4,
                margin_end: 12,
            });
            const row = new Adw.ActionRow({
                title: app.desktop.get_name(),
                use_markup: false,
                subtitle: _('Tray icon'),
            });
            row.add_prefix(image);
            for (const direction of [-1, 1]) {
                const up = direction === -1;
                const button = new Gtk.Button({
                    icon_name: up ? 'go-up-symbolic' : 'go-down-symbolic',
                    tooltip_text: up ? _('Move left in tray') : _('Move right in tray'),
                    valign: Gtk.Align.CENTER,
                    sensitive: up ? i > 0 : i + 1 < apps.length,
                    css_classes: ['flat'],
                });
                button.connect('clicked', () => {
                    const order = moveApp(ids, ids[i], direction);
                    settings.set_strv('tray-order', order);
                });
                row.add_suffix(button);
            }
            row.add_suffix(sw);
            row.activatable_widget = sw;
            sw.connect('notify::active', () => {
                const cur = settings.get_strv('hidden-apps');
                if (!sw.active) {
                    // Hide: write the stable app name.
                    if (!cur.includes(app.label))
                        cur.push(app.label);
                } else {
                    // Show: drop any rule that matched this app.
                    const next = cur.filter(p =>
                        !app.matchNames.some(n => this._matches(n, p, mode)));
                    settings.set_strv('hidden-apps', next);
                    return;
                }
                settings.set_strv('hidden-apps', cur);
            });
            this._appsGroup.add(row);
            this._appRows.push(row);
        }

        // Keep unmatched rules editable without listing them as installed apps.
        for (const p of hidden) {
            if (apps.some(a => a.matchNames.some(n => this._matches(n, p, mode))))
                continue;
            const rm = new Gtk.Button({
                icon_name: 'user-trash-symbolic',
                valign: Gtk.Align.CENTER,
            });
            rm.add_css_class('flat');
            const row = new Adw.ActionRow({title: p, use_markup: false});
            row.add_suffix(rm);
            rm.connect('clicked', () => {
                settings.set_strv('hidden-apps',
                    settings.get_strv('hidden-apps').filter(x => x !== p));
            });
            this._otherRules.add_row(row);
            this._ruleRows.push(row);
        }
        this._otherRules.visible = this._ruleRows.length > 0;
    }
}
