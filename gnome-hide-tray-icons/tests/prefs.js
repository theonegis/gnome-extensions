import Adw from 'gi://Adw?version=1';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';

function check(condition, message) {
    if (!condition)
        throw Error(message);
}

function* children(widget) {
    for (const child of widget) {
        yield child;
        yield* children(child);
    }
}

check(GLib.getenv('GSETTINGS_BACKEND') === 'memory', 'Use tests/prefs.sh');
Adw.init();
const {default: Preferences} = await import('./ui.js');
const settings = new Gio.Settings({schema_id: 'org.gnome.shell.extensions.hide-tray-icons'});
settings.set_string('known-apps', JSON.stringify([{label: 'TrayOne'}, {label: 'TrayTwo'}]));
const prefs = new Preferences();
prefs.path = GLib.get_current_dir();
prefs.getSettings = schema => schema ? new Gio.Settings({schema_id: schema}) : settings;
const window = new Adw.PreferencesWindow();
prefs.fillPreferencesWindow(window);
const titles = () => prefs._appRows.map(r => r.title).join(',');
const button = (i, direction) => [...children(prefs._appRows[i])].find(
    w => w instanceof Gtk.Button && w.icon_name === 'go-' + direction + '-symbolic');
check(titles() === 'TrayTwo,TrayOne', 'Recent first');
check(!button(0, 'up').sensitive && !button(1, 'down').sensitive, 'Bounds');
button(0, 'down').emit('clicked');
check(titles() === 'TrayOne,TrayTwo', 'Lower icon');
check(settings.get_strv('tray-order').join() === 'TrayOne.desktop,TrayTwo.desktop', 'Saved order');
button(1, 'up').emit('clicked');
check(titles() === 'TrayTwo,TrayOne', 'Raise icon');
check(!settings.get_strv('hidden-apps').length, 'Sorting must not hide an icon');
print('Tray preferences passed');
window.close();
