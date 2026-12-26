// SPDX-License-Identifier: GPL-3.0-or-later
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

function file(path) {
    return !!path && GLib.file_test(path, GLib.FileTest.IS_REGULAR);
}

function flatpakInstalled(id) {
    if (!/^[\w-]+(?:\.[\w-]+)+$/.test(id))
        return false;
    const roots = [GLib.get_user_data_dir() + '/flatpak', '/var/lib/flatpak'];
    for (const dir of GLib.get_system_data_dirs()) {
        if (dir.endsWith('/exports/share'))
            roots.push(dir.slice(0, -'/exports/share'.length));
    }
    return roots.some(root => file(root + '/app/' + id + '/current/active/metadata'));
}

// Parse launcher arguments without running the launcher. Finding env, flatpak
// or an interpreter on PATH alone doesn't prove that the GUI is installed.
function installedCommand(app) {
    const command = app.get_commandline();
    const flatpak = app.get_string('X-Flatpak');
    if (flatpak && !flatpakInstalled(flatpak))
        return false;
    if (!command)
        return app.get_boolean('DBusActivatable') && hasService(app.get_id().slice(0, -8));

    const [, args] = GLib.shell_parse_argv(command);
    if (GLib.path_get_basename(args[0]) === 'env') {
        args.shift();
        while (args.length) {
            if (['-u', '--unset', '-C', '--chdir'].includes(args[0]))
                args.splice(0, 2);
            else if (/^(-|\w+=)/.test(args[0]))
                args.shift();
            else
                break;
        }
    }

    const program = args.shift();
    if (!program || !GLib.find_program_in_path(program))
        return false;
    const exe = GLib.path_get_basename(program);
    if (exe === 'flatpak' && args[0] === 'run') {
        const id = args.slice(1).find(arg => !arg.startsWith('-'));
        return flatpak ? !!id : !!id && flatpakInstalled(id);
    }
    if (exe === 'gapplication' && args[0] === 'launch')
        return hasService(args[1]);
    if (exe === 'snap' && args[0] === 'run')
        return !!args[1] && file('/snap/bin/' + args[1]);
    if (/^(?:python[\d.]*|sh|bash|dash|zsh|fish|perl|node|ruby)$/.test(exe)) {
        const script = args.find(arg => !arg.startsWith('-'));
        return !!script && GLib.path_is_absolute(script) && file(script);
    }
    // Installer stubs and store detail pages are not the advertised apps.
    return !exe.endsWith('-installer') &&
        !(exe === 'gnome-software' && args.some(arg => arg.startsWith('--details')));
}

function hasService(id) {
    return !!id && [GLib.get_user_data_dir(), ...GLib.get_system_data_dirs()]
        .some(dir => file(dir + '/dbus-1/services/' + id + '.service'));
}

export function installedApps(entries = Gio.AppInfo.get_all()) {
    const groups = new Map();
    for (const app of entries) {
        try {
            const id = app.get_id();
            if (!id?.endsWith('.desktop') || !app.should_show() ||
                app.get_string('Type') !== 'Application' || app.get_boolean('Terminal') ||
                !file(app.get_filename()) || !installedCommand(app))
                continue;
            const name = app.get_display_name().normalize('NFKC').trim().toLowerCase();
            if (!name)
                continue;
            const wm = app.get_startup_wm_class();
            const group = groups.get(name) ?? {app, ids: [], classes: []};
            if (wm && id === wm + '.desktop')
                group.app = app;
            group.ids.push(id);
            group.classes.push(id.slice(0, -8), wm);
            groups.set(name, group);
        } catch {
            // A malformed or concurrently removed launcher cannot be used.
        }
    }
    return [...groups.values()];
}

// All aliases of one picker row resolve to the same desktop ID. Never
// associate an unknown desktop ID via another application's WM class.
export class Selection {
    constructor(apps, enabled) {
        this.ids = new Map();
        this.classes = new Map();
        for (const {app, ids, classes} of apps) {
            const id = app.get_id();
            for (const alias of ids)
                this.ids.set(alias, id);
            for (const name of classes) {
                if (!name)
                    continue;
                const key = name.toLowerCase();
                const conflict = this.classes.has(key) && this.classes.get(key) !== id;
                this.classes.set(key, conflict ? null : id);
            }
        }
        this.setEnabled(enabled);
    }

    setEnabled(enabled) {
        this.enabled = new Set(enabled.map(id => this.ids.get(id)).filter(Boolean));
        this.enabledAliases = [...this.ids].filter(([, id]) => this.enabled.has(id))
            .map(([alias]) => alias);
    }

    match(desktopId, names) {
        let id = this.ids.get(desktopId);
        if (!id) {
            if (desktopId?.endsWith('.desktop'))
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
