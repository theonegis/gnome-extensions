// Tray titles come from processes, so only trust names that resolve to a
// visible desktop entry. Never persist script names or session identifiers.
const SCRIPT = /\.(?:pyw?|sh|bash|zsh|fish|[cm]?js|pl|rb|lua)$/i;

function isStableName(name) {
    return typeof name === 'string' && name.trim() !== '' &&
        !name.startsWith(':') && !name.includes('/') &&
        !name.startsWith('org.kde.StatusNotifierItem-') &&
        !SCRIPT.test(name.trim());
}

export class TrayHistory {
    constructor(known, installed) {
        this._apps = new Map();
        this._desktops = new Map();
        this._byName = new Map();
        this._byId = new Map();
        for (const app of installed) {
            if (!app.should_show() || !app.get_id() || !isStableName(app.get_name()))
                continue;
            this._desktops.set(app.get_id(), app);
            this._byName.set(app.get_name().toLowerCase(), app);
            const id = app.get_id().replace(/\.desktop$/i, '');
            for (const key of [id, app.get_startup_wm_class()]) {
                if (key)
                    this._byId.set(key.toLowerCase(), app);
            }
        }

        if (Array.isArray(known)) {
            for (const info of known)
                this.add(info);
        }
    }

    static fromSettings(settings, installed) {
        let known = [];
        try {
            known = JSON.parse(settings.get_string('known-apps'));
        } catch (e) {
            // An unreadable history should not prevent new tray icons working.
        }
        return new TrayHistory(known, installed);
    }

    add(info) {
        const aliases = Array.isArray(info?.names) ? info.names : [];
        const names = [info?.label, ...aliases].filter(isStableName);
        if (!names.length)
            return;

        // Once migrated, require the same desktop file. A shared alias
        // must not resurrect an uninstalled app as a different launcher.
        let label = names[0];
        let desktop;
        if (typeof info?.id === 'string' && info.id.endsWith('.desktop')) {
            desktop = this._desktops.get(info.id);
        } else {
            // Live indicators and v3 records only have tray identifiers.
            for (const name of names) {
                const key = name.toLowerCase();
                desktop = this._byName.get(key) ?? this._byId.get(key);
                if (desktop) {
                    label = name;
                    break;
                }
            }
        }
        if (!desktop)
            return;

        const id = desktop.get_id();
        if (!this._apps.has(id))
            this._apps.set(id, {desktop, label, matchNames: []});
        const app = this._apps.get(id);
        app.matchNames = [...new Set([...app.matchNames, ...names])];
        return id;
    }

    get apps() {
        return [...this._apps.values()];
    }

    save(settings) {
        const records = this.apps.map(({desktop, label, matchNames}) => ({
            id: desktop.get_id(), label, names: matchNames,
        }));
        const value = JSON.stringify(records);
        if (value !== settings.get_string('known-apps'))
            settings.set_string('known-apps', value);
    }
}

// Preserve the saved order across Shell sessions, not the order in which
// D-Bus proxies happen to become ready. Newly discovered apps go on the left.
export function orderedTrayApps(apps, saved) {
    const pending = new Map(apps.map(app => [app.desktop.get_id(), app]));
    const known = [];
    for (const id of saved) {
        if (pending.has(id)) {
            known.push(pending.get(id));
            pending.delete(id);
        }
    }
    return [...pending.values()].reverse().concat(known);
}

export function moveApp(ids, id, direction) {
    const index = ids.indexOf(id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= ids.length)
        return ids;
    const moved = ids.slice();
    [moved[index], moved[target]] = [moved[target], moved[index]];
    return moved;
}

// Swap only the slots occupied by tray icons. System controls may be
// interleaved; moving just one child would also move the intervening ones.
export function sortTraySlots(box, ranks, reverse) {
    const children = box.get_children();
    const slots = [];
    const icons = [];
    children.forEach((child, index) => {
        if (ranks.has(child)) {
            slots.push(index);
            icons.push(child);
        }
    });
    const desired = icons.slice().sort((a, b) =>
        (reverse ? -1 : 1) * (ranks.get(a) - ranks.get(b)));
    for (let i = 0; i < icons.length; i++) {
        if (icons[i] === desired[i])
            continue;
        const j = icons.indexOf(desired[i], i + 1);
        box.set_child_at_index(icons[j], slots[i]);
        box.set_child_at_index(icons[i], slots[j]);
        [icons[i], icons[j]] = [icons[j], icons[i]];
    }
}
