// SPDX-License-Identifier: GPL-3.0-or-later
import Shell from 'gi://Shell';
import Gio from 'gi://Gio';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

const SCALE = Number(GLib.getenv('UWB_SCALE') ?? 1);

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

// Compare the visible title bar, the empty mask and the original minus
// (20 px from the left of the group, clear of the replacement at 40 px).
async function checkBackground(root) {
    const [x, y] = root.get_transformed_position();
    const [content] = await new Shell.Screenshot().screenshot_stage_to_content();
    const stream = Gio.MemoryOutputStream.new_resizable();
    try {
        const strip = await Shell.Screenshot.composite_to_stream(
            content.get_texture(), x - 10 * SCALE, y + 19 * SCALE,
            44 * SCALE, 2, 1, null, 0, 0, 1, stream);
        const data = strip.get_pixels();
        const pixel = i => {
            const start = i * SCALE * strip.n_channels;
            return Array.from(data.slice(start, start + 3));
        };
        const base = pixel(1);
        const samples = [pixel(20), pixel(30)];
        console.log('UWB RGB ' + JSON.stringify([base, ...samples]));
        check(samples.every(rgb => rgb.every((v, i) => Math.abs(v - base[i]) <= 3)),
            'Double opacity or native glyph showing through the mask');
    } finally {
        stream.close(null);
    }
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
        if (GLib.getenv('UWB_BLUR_ZIP')) {
            check(win.blur_actor?.mapped, 'Missing Blur my Shell backdrop ' + win.get_wm_class());
            const apps = global.blur_my_shell.getSettings().get_child('applications');
            for (const opacity of [204, 153, 255, 204]) {
                apps.set_int('opacity', opacity);
                await wait(170);
                await checkBackground(buttons().root);
            }
            for (const enabled of [false, true]) {
                apps.set_boolean('blur', enabled);
                await wait(400);
                check(Boolean(win.blur_actor) === enabled, 'Blur toggle failed');
                await checkBackground(buttons().root);
            }
        }
        settings.set_strv('enabled-apps', []);
        check(!buttons(), 'Disabled app still active');
        settings.set_strv('enabled-apps', ['uwb-sample.desktop']);
        await wait(400);
        proc.send_signal(10); // SIGUSR1 switches the client theme.
        await wait(2400);
        check(buttons()?.colors.icon.includes('(255,255,255,'), 'Dark title bar');

        if (GLib.getenv('UWB_BLUR_ZIP'))
            await checkBackground(buttons().root);

        const click = async offset => {
            const f = win.get_frame_rect();
            const inset = win.get_maximized() === 3 ? 3 : 13;
            const [x, y] = buttons().root.get_transformed_position();
            check(x === f.x + f.width - (inset + 120) * SCALE && y === f.y, 'Wrong panel position');
            check(buttons().root.get_transformed_size()[1] === 40 * SCALE, 'Wrong panel height');
            pointer.notify_absolute_motion(GLib.get_monotonic_time(),
                f.x + f.width - (inset + offset) * SCALE, f.y + 20 * SCALE);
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
        check(left === frame.x + frame.width - 133 * SCALE && top === frame.y,
            'Subsurface offset was applied to window coordinates');
        pointer.notify_absolute_motion(GLib.get_monotonic_time(), left + 72 * SCALE, top + 20 * SCALE);
        await wait(250);
        check(ext.stateObj._bindings.get(childWindow)?.buttons?.index === 1,
            'Incorrect hover on a separate surface');
        layered.force_exit();
        await wait(500);

        const wide = launch('--wide');
        await wait(1900);
        const target = find();
        const binding = ext.stateObj._bindings.get(target);
        check(binding?.buttons, 'Controls entirely outside initial crop');
        const rect = target.meta_window.get_frame_rect();
        const root = binding.buttons.root;
        check(root.get_transformed_position()[0] === rect.x + rect.width - 344 * SCALE &&
            root.get_transformed_size()[1] === 88 * SCALE, 'Expanded crop coordinates');
        check(binding.scan.width < 384 && binding.scan.height < 112, 'Crop did not shrink');
        wide.force_exit();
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
