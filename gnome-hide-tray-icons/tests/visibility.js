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
        function add(title, key = role) {
            const button = new PanelMenu.Button(0.5, title, true);
            button._indicator = new Signals.EventEmitter();
            button._indicator.title = title;
            button._indicator.id = title.toLowerCase();
            Main.panel.addToStatusArea(key, button, 1, 'right');
            ext._track(key, button);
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
        ext._track(asyncRole, asyncButton);
        await wait(350);
        check(hidden(asyncButton), 'Resolve a delayed D-Bus identity');
        settings.set_string('match-mode', 'exact');
        check(hidden(asyncButton), 'Keep D-Bus names when rules change');
        asyncButton.destroy();
        item.unexport();

        const last = add('Skykeep');
        check(hidden(last), 'Exact match');
        const beta = add('TrayBeta', 'appindicator-test-beta');
        const gamma = add('TrayGamma', 'appindicator-test-gamma');
        const box = last.container.get_parent();
        const testOrder = async (...buttons) => {
            await wait(160);
            const children = box.get_children();
            const positions = buttons.map(b => children.indexOf(b.container));
            check(positions.every((x, i) => x >= 0 && (!i || x > positions[i - 1])),
                'Unexpected tray order ' + positions.join(','));
        };
        await testOrder(gamma, beta, last);
        const manual = ['test-TrayBeta.desktop', 'Skykeep.desktop', 'test-TrayGamma.desktop'];
        settings.set_strv('tray-order', manual);
        await testOrder(beta, last, gamma);
        check(hidden(last), 'Sorting must preserve hidden rules');
        settings.set_strv('hidden-apps', []);
        check(!hidden(last), 'Showing again after sorting');
        await testOrder(beta, last, gamma);
        gamma.destroy();
        const replacement = add('TrayGamma', 'appindicator-test-gamma');
        await testOrder(beta, last, replacement);
        const delta = add('TrayDelta', 'appindicator-test-delta');
        await testOrder(delta, beta, last, replacement);
        check(settings.get_strv('tray-order').join() === ['test-TrayDelta.desktop', ...manual].join(),
            'New icon must be saved on the left');
        settings.set_strv('hidden-apps', ['Skykeep']);
        ext.disable();
        check(!hidden(last), 'Disabling must release the visibility guard');
        box.set_child_at_index(replacement.container, 0);
        ext.enable();
        await testOrder(delta, beta, last, replacement);
        check(hidden(last), 'Re-enabled extension must hide Skykeep');
        for (const icon of [last, beta, replacement, delta])
            icon.destroy();
        // Exercise the real D-Bus host and its panel insertion callback.
        const props = {Title: 'Skykeep', Id: 'skykeep', Status: 'Active',
            Menu: '/MenuBar', IconName: 'folder'};
        const properties = Object.keys(props).map(name =>
            `<property name="${name}" type="${name === 'Menu' ? 'o' : 's'}" access="read"/>`);
        const live = Gio.DBusExportedObject.wrapJSObject(
            '<node><interface name="org.kde.StatusNotifierItem">' +
            properties.join('') + '</interface></node>', props);
        const file = ext.dir.resolve_relative_path('indicator/interfaces-xml/DBusMenu.xml');
        const menuXml = new TextDecoder().decode(file.load_contents(null)[1]);
        const menu = Gio.DBusExportedObject.wrapJSObject('<node>' + menuXml + '</node>', {
            Version: 3, TextDirection: 'ltr', Status: 'normal', IconThemePath: [],
            GetLayout: () => [1, [0, {}, []]],
            GetGroupProperties: () => [],
            AboutToShow: () => false,
            Event: () => {},
        });
        menu.export(Gio.DBus.session, '/MenuBar');
        live.export(Gio.DBus.session, '/TestTrayItem');
        for (let cycle = 0; cycle < 2; cycle++) {
            await wait(250);
            await new Promise((resolve, reject) => Gio.DBus.session.call(
                'org.kde.StatusNotifierWatcher', '/StatusNotifierWatcher',
                'org.kde.StatusNotifierWatcher', 'RegisterStatusNotifierItem',
                new GLib.Variant('(s)', ['/TestTrayItem']), null,
                Gio.DBusCallFlags.NONE, 2500, null, (bus, result) => {
                    try { resolve(bus.call_finish(result)); } catch (e) { reject(e); }
                }));
            await wait(500);
            const icons = () => Object.values(Main.panel.statusArea)
                .filter(actor => actor?._indicator?.id === 'skykeep');
            check(icons().length === 1 && !icons()[0].container.visible, 'Host hides registered icon');
            const appearance = ext.getSettings('org.gnome.shell.extensions.zorin-appindicator');
            for (const pos of ['left', 'right']) {
                appearance.set_string('tray-pos', pos);
                check(icons().length === 1 && icons()[0].container.get_parent() === Main.panel['_' + pos + 'Box'],
                    'Tray position follows settings');
            }
            settings.set_strv('hidden-apps', []);
            check(!hidden(icons()[0]), 'Host restores registered icon');
            settings.set_strv('hidden-apps', ['Skykeep']);
            ext.disable();
            check(!icons().length, 'Host releases icons');
            ext.enable();
        }
        live.unexport();
        menu.unexport();
        console.log('TRAY TEST PASS');
    }
}
