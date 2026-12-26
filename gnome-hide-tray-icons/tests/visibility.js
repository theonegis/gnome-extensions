import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as Signals from 'resource:///org/gnome/shell/misc/signals.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

const wait = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    resolve();
    return GLib.SOURCE_REMOVE;
}));

function check(ok, message) {
    if (!ok)
        throw new Error(message);
}

export default class TrayTest extends Extension {
    enable() {
        this.run().catch(error => logError(error, 'TRAY TEST FAIL'))
            .finally(() => global.context.terminate());
    }

    disable() {}

    async run() {
        await wait(1600);
        Main.overview.hide();
        await wait(400);
        const ext = Main.extensionManager.lookup('hide-tray-icons@tanzhenyu').stateObj;
        const settings = ext.getSettings();
        const role = 'appindicator-org.kde.StatusNotifierItem-10845-1';
        function add(title) {
            const button = new PanelMenu.Button(0.5, title, true);
            button._indicator = new Signals.EventEmitter();
            button._indicator.title = title;
            button._indicator.id = title.toLowerCase();
            Main.panel.addToStatusArea(role, button);
            return button;
        }
        const hidden = button => !button.visible || !button.container.visible;
        const first = add('Skykeep');
        check(hidden(first), 'Initially hidden');
        first.destroy();
        const next = add('Skykeep');
        next.show();
        next._indicator.emit('reset');
        check(hidden(next), 'A replacement button must stay hidden after status/reset');
        next.container.show();
        check(hidden(next), 'A panel relayout cannot reveal a hidden item');
        settings.set_strv('hidden-apps', []);
        check(!hidden(next), 'Rule removal must restore the item');
        next.hide();
        next._indicator.emit('status');
        check(!next.visible, 'Do not reveal passive items that AppIndicator hid');
        next.destroy();

        // The SNI name can be available before the panel proxy has loaded it.
        const xml = '<node><interface name="org.kde.StatusNotifierItem">' +
            '<property name="Title" type="s" access="read"/>' +
            '<property name="Id" type="s" access="read"/></interface></node>';
        const item = Gio.DBusExportedObject.wrapJSObject(xml, {Title: 'Skykeep', Id: 'skykeep'});
        item.export(Gio.DBus.session, '/StatusNotifierItem');
        const asyncButton = new PanelMenu.Button(0.5, 'Calendar', true);
        const asyncRole = 'appindicator-' + Gio.DBus.session.get_unique_name() + '@/StatusNotifierItem';
        settings.set_strv('hidden-apps', ['Skykeep']);
        Main.panel.addToStatusArea(asyncRole, asyncButton);
        await wait(350);
        check(hidden(asyncButton), 'Resolve a delayed D-Bus identity');
        settings.set_string('match-mode', 'exact');
        check(hidden(asyncButton), 'Keep D-Bus names when rules change');
        asyncButton.destroy();
        item.unexport();

        const last = add('Skykeep');
        check(hidden(last), 'Exact match');
        ext.disable();
        check(!hidden(last), 'Disabling must release the visibility guard');
        last.destroy();
        ext.enable();
        console.log('TRAY TEST PASS');
    }
}
