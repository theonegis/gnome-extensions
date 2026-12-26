// SPDX-License-Identifier: GPL-3.0-or-later
import Gio from 'gi://Gio';

export function installedApps() {
    return Gio.AppInfo.get_all().filter(app =>
        app.should_show() && app.get_id()?.endsWith('.desktop'));
}

// Prefer GNOME's desktop ID. Fall back only to unambiguous exact class
// matches when the tracker has not associated a launcher with a window.
export class Selection {
    constructor(apps, enabled) {
        this.ids = new Set();
        this.classes = new Map();
        this.enabled = new Set(enabled);
        for (const app of apps) {
            const id = app.get_id();
            this.ids.add(id);
            for (const name of [id.slice(0, -8), app.get_startup_wm_class?.()]) {
                if (!name)
                    continue;
                const key = name.toLowerCase();
                const conflict = this.classes.has(key) && this.classes.get(key) !== id;
                this.classes.set(key, conflict ? null : id);
            }
        }
    }

    match(desktopId, names) {
        let id = desktopId;
        if (!this.ids.has(id)) {
            if (id?.endsWith('.desktop'))
                return null;
            const matches = new Set(names.map(name =>
                this.classes.get(name?.toLowerCase())).filter(Boolean));
            if (matches.size !== 1)
                return null;
            [id] = matches;
        }
        return this.enabled.has(id) ? id : null;
    }
}
