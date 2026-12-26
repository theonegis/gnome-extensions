// Tray Icon Manager — selectively hide AppIndicator / legacy tray icons.
//
// AppIndicator owns the button's visible flag (ready, status, reset). Hide
// its panel container instead. Never remove, reparent or replace the button.
// Never keep a reference to a button across an asynchronous D-Bus call.

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {TransientSignalHolder} from 'resource:///org/gnome/shell/misc/signalTracker.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {TrayHistory, orderedTrayApps, sortTraySlots} from './trayApps.js';

const PREFIX = 'appindicator-';
const SNI_IFACE = 'org.kde.StatusNotifierItem';

export default class HideTrayIconsExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._hidden = this._settings.get_strv('hidden-apps');
        this._monitor = Gio.AppInfoMonitor.get();
        this._monitorId = this._monitor.connect('changed', () => {
            this._refreshHistory();
            this._applyAll();
        });
        this._orderIdle = 0;
        this._orderId = this._settings.connect('changed::tray-order', () => this._queueOrder());
        this._refreshHistory();
        // A notifier may be removed and recreated under the same D-Bus role.
        this._states = new WeakMap();
        this._bus = null;

        // Wrap addToStatusArea, but let the original ALWAYS run first so the
        // actor keeps its normal parent/lifecycle. Then apply visibility.
        this._origAdd = Main.panel.addToStatusArea;
        const ext = this;
        Main.panel.addToStatusArea = function (role, indicator, position, box) {
            const result = ext._origAdd.call(this, role, indicator, position, box);
            if (this === Main.panel && typeof role === 'string' && role.startsWith(PREFIX))
                ext._track(role, indicator);
            return result;
        };

        this._changedId = this._settings.connect('changed::hidden-apps', () => {
            this._hidden = this._settings.get_strv('hidden-apps');
            this._applyAll();
        });
        this._modeId = this._settings.connect('changed::match-mode', () =>
            this._applyAll());

        this._applyAll();
    }

    disable() {
        this._settings.disconnect(this._orderId);
        if (this._orderIdle)
            GLib.Source.remove(this._orderIdle);
        this._orderIdle = 0;
        this._monitor.disconnect(this._monitorId);
        this._monitor = null;
        this._history = null;
        if (this._changedId) {
            this._settings.disconnect(this._changedId);
            this._changedId = 0;
        }
        if (this._modeId) {
            this._settings.disconnect(this._modeId);
            this._modeId = 0;
        }

        // Release our guards before restoring any containers we hid.
        for (const actor of Object.values(Main.panel.statusArea)) {
            const state = this._states.get(actor);
            if (!state)
                continue;
            state.signals.destroy();
            if (state.hidden)
                actor.container.visible = true;
        }
        this._states = null;
        this._bus = null;

        if (this._origAdd) {
            Main.panel.addToStatusArea = this._origAdd;
            this._origAdd = null;
        }
        this._settings = null;
    }

    // ---- matching -------------------------------------------------------

    _names(indicator) {
        const out = [];
        const push = v => {
            if (typeof v === 'string' && v.length && !out.includes(v))
                out.push(v);
        };
        try {
            push(indicator.accessibleName);
        } catch (e) {}

        const ind = indicator._indicator;
        if (ind) {
            for (const key of ['title', 'id', 'uniqueId', 'accessibleName', 'service', 'busName']) {
                try {
                    push(ind[key]);
                } catch (e) {}
            }
        }

        const icon = indicator._icon;
        if (icon) {
            try {
                push(icon.wm_class);
            } catch (e) {}
            try {
                push(icon.title);
            } catch (e) {}
        }
        return out;
    }

    _matches(names) {
        const mode = this._settings.get_string('match-mode');
        for (const pattern of this._hidden) {
            if (!pattern)
                continue;
            const p = pattern.toLowerCase();
            for (const n of names) {
                const l = n.toLowerCase();
                if (mode === 'exact' ? l === p : l.includes(p))
                    return true;
            }
        }
        return false;
    }

    // ---- visibility -----------------------------------------------------

    _applyAll() {
        for (const role of Object.keys(Main.panel.statusArea)) {
            if (!role.startsWith(PREFIX))
                continue;
            const actor = Main.panel.statusArea[role];
            if (!actor)
                continue;
            this._track(role, actor);
        }
    }

    _applyTo(actor, state) {
        const names = [...this._names(actor), ...state.sniNames];
        const hide = this._matches(names);
        if (hide || state.hidden) {
            state.hidden = hide;
            actor.container.visible = !hide;
        }
        const id = this._history.add({names});
        if (id)
            this._history.save(this._settings);
        if (state.id !== id) {
            state.id = id;
            this._queueOrder();
        }
    }

    // ---- stable SNI identity (D-Bus) -----------------------------------

    _roleToSni(role) {
        let s = role.startsWith(PREFIX) ? role.slice(PREFIX.length) : role;
        let bus = s, path = '/StatusNotifierItem';
        const at = s.indexOf('@');
        if (at >= 0) {
            bus = s.slice(0, at);
            path = s.slice(at + 1) || '/StatusNotifierItem';
        }
        // Legacy tray roles need no D-Bus property lookup.
        return Gio.dbus_is_name(bus) && GLib.Variant.is_object_path(path)
            ? {bus, path} : null;
    }

    // Query SNI properties asynchronously. We never hold an actor reference
    // across the async boundary — we look it up again from statusArea so a
    // disposed actor can never be touched (v1 crash root cause).
    _querySni(role, state) {
        const sni = this._roleToSni(role);
        if (!sni)
            return;

        const settings = this._settings;
        const enrich = value => {
            if (!value || typeof value !== 'string' || this._settings !== settings)
                return;
            const actor = Main.panel.statusArea[role];
            if (!actor || this._states?.get(actor) !== state)
                return;
            state.sniNames.add(value);
            this._applyTo(actor, state);
        };

        const doQuery = bus => {
            for (const prop of ['Title', 'Id']) {
                try {
                    bus.call(sni.bus, sni.path, 'org.freedesktop.DBus.Properties',
                        'Get', new GLib.Variant('(ss)', [SNI_IFACE, prop]),
                        null, Gio.DBusCallFlags.NONE, 2000, null,
                        (conn, res) => {
                            try {
                                const v = conn.call_finish(res).recursiveUnpack()[0];
                                enrich(v);
                            } catch (e) {}
                        });
                } catch (e) {}
            }
        };

        if (this._bus) {
            doQuery(this._bus);
        } else {
            Gio.bus_get(Gio.BusType.SESSION, null, (src, res) => {
                try {
                    const bus = Gio.bus_get_finish(res);
                    if (this._settings !== settings)
                        return;
                    this._bus = bus;
                    doQuery(this._bus);
                } catch (e) {}
            });
        }
    }

    // ---- known apps registry (shared with prefs) ------------------------

    _refreshHistory() {
        // Migrate old records on enable and prune removals without waiting
        // for the preferences window to be opened.
        this._history = TrayHistory.fromSettings(this._settings, Gio.AppInfo.get_all());
        this._history.save(this._settings);
        this._queueOrder();
    }

    // Merge bursts of panel additions and late SNI properties. Resolve the
    // current containers here so a removed button is never captured by idle.
    _queueOrder() {
        if (this._orderIdle)
            return;
        this._orderIdle = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._applyOrder();
            this._orderIdle = 0;
            return GLib.SOURCE_REMOVE;
        });
    }

    _applyOrder() {
        const saved = this._settings.get_strv('tray-order');
        const ids = orderedTrayApps(this._history.apps, saved).map(app => app.desktop.get_id());
        if (ids.length !== saved.length || ids.some((id, i) => id !== saved[i]))
            this._settings.set_strv('tray-order', ids);

        const indices = new Map(ids.map((id, i) => [id, i]));
        const ranks = new Map();
        const parents = new Set();
        for (const actor of Object.values(Main.panel.statusArea)) {
            const state = this._states.get(actor);
            if (!state)
                continue;
            const parent = actor.container?.get_parent();
            if (!parent)
                continue;
            // Unknown indicators never enter settings, even temporarily.
            ranks.set(actor.container, indices.get(state.id) ?? -1);
            parents.add(parent);
        }
        for (const box of parents)
            sortTraySlots(box, ranks, box.get_text_direction() === Clutter.TextDirection.RTL);
    }

    _track(role, actor) {
        let state = this._states.get(actor);
        if (!state) {
            // Tie the connections to the actual button, not its reusable role.
            // The holder disconnects automatically on actor destruction.
            const signals = new TransientSignalHolder(actor);
            state = {signals, hidden: false, sniNames: new Set()};
            this._states.set(actor, state);
            actor.container.connectObject('notify::visible', container => {
                if (state.hidden && container.visible)
                    container.visible = false;
            }, signals);

            const refresh = () => {
                const current = Main.panel.statusArea[role];
                if (current && this._states?.get(current) === state)
                    this._applyTo(current, state);
            };
            actor._indicator?.connectObject?.('ready', refresh,
                'accessible-name', refresh, 'reset', refresh, 'status', refresh, signals);
            this._querySni(role, state);
        }
        this._applyTo(actor, state);
        this._queueOrder();
    }
}
