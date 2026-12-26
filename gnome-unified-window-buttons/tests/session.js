// SPDX-License-Identifier: GPL-3.0-or-later
import Gio from 'gi://Gio';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

function wait(ms) {
    return new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        resolve();
        return GLib.SOURCE_REMOVE;
    }));
}

function check(value, message) {
    if (!value)
        throw new Error(message);
}

// Installed only in the private headless session created by wayland.sh.
export default class SmokeTest extends Extension {
    enable() {
        this.run().catch(error => logError(error, 'UWB FAIL'))
            .finally(() => global.context.terminate());
    }

    disable() {}

    async run() {
        await wait(1500);
        Main.overview.hide();
        await wait(550);
        const ext = Main.extensionManager.lookup('unified-window-buttons@tanzhenyu');
        check(ext?.state === 1, 'enable ' + ext?.error);
        const settings = ext.stateObj._settings;
        const seat = Clutter.get_default_backend().get_default_seat();
        const pointer = seat.create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
        const launch = (...args) => Gio.Subprocess.new(['/usr/bin/python3',
            GLib.get_home_dir() + '/probe.py', ...args], Gio.SubprocessFlags.NONE);
        const find = () => global.get_window_actors().find(a => a.meta_window.title === 'UWBProbe');
        const proc = launch();
        await wait(1000);
        const actor = find();
        const win = actor.meta_window;
        const buttons = () => ext.stateObj._bindings.get(actor)?.buttons;
        check(!buttons(), 'Unselected app changed');
        settings.set_strv('enabled-apps', ['uwb-sample.desktop']);
        await wait(700);
        check(buttons()?.colors.icon.includes('(0,0,0,'), 'Light title bar');
        settings.set_strv('enabled-apps', []);
        check(!buttons(), 'Disabled app still active');
        settings.set_strv('enabled-apps', ['uwb-sample.desktop']);
        await wait(400);
        proc.send_signal(10); // SIGUSR1 switches the client theme.
        await wait(2400);
        check(buttons()?.colors.icon.includes('(255,255,255,'), 'Dark title bar');

        const click = async offset => {
            const f = win.get_frame_rect();
            const inset = win.get_maximized() === 3 ? 3 : 13;
            const [x, y] = buttons().root.get_transformed_position();
            check(x === f.x + f.width - inset - 120 && y === f.y, 'Wrong panel position');
            check(buttons().root.height === 40, 'Wrong panel height');
            pointer.notify_absolute_motion(GLib.get_monotonic_time(),
                f.x + f.width - inset - offset, f.y + 20);
            await wait(220);
            check(buttons()?.index === 2 - Math.floor(offset / 32), 'Wrong hover target');
            pointer.notify_button(GLib.get_monotonic_time(), 1, Clutter.ButtonState.PRESSED);
            pointer.notify_button(GLib.get_monotonic_time(), 1, Clutter.ButtonState.RELEASED);
            await wait(700);
        };
        await click(38); // Inside the original close target, now maximize.
        check(win.get_maximized() === 3, 'Maximize');
        await click(48);
        check(win.get_maximized() === 0, 'Restore');
        await click(80);
        check(win.minimized, 'Minimize');
        win.unminimize();
        await wait(700);
        await click(16);
        check(!global.get_window_actors().includes(actor), 'Close');
        check(!ext.stateObj._bindings.has(actor), 'Cleanup');

        const layered = launch('--layered');
        await wait(1900);
        const childWindow = find();
        check(childWindow, 'Layered test window missing');
        const panel = ext.stateObj._bindings.get(childWindow)?.buttons?.root;
        check(panel, 'Buttons on a separate title surface not detected');
        const frame = childWindow.meta_window.get_frame_rect();
        const [left, top] = panel.get_transformed_position();
        check(left === frame.x + frame.width - 133 && top === frame.y,
            'Subsurface offset was applied to window coordinates');
        pointer.notify_absolute_motion(GLib.get_monotonic_time(), left + 72, top + 20);
        await wait(250);
        check(ext.stateObj._bindings.get(childWindow)?.buttons?.index === 1,
            'Incorrect hover on a separate surface');
        layered.force_exit();
        await wait(500);

        const native = launch('--native');
        for (let i = 0; i < 30 && !find(); i++)
            await wait(100);
        check(find(), 'Native test window missing');
        await wait(1500);
        check(!ext.stateObj._bindings.get(find())?.buttons, 'GTK title bar changed');
        native.force_exit();
        console.log('UWB done');
    }
}
