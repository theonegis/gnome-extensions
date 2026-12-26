// SPDX-License-Identifier: GPL-2.0-or-later
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { getInputSourceManager } from 'resource:///org/gnome/shell/ui/status/keyboard.js';
import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';

function wait(ms) {
  return new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    resolve();
    return GLib.SOURCE_REMOVE;
  }));
}

function check(value, message) {
  if (!value) throw new Error(message);
}

export default class SmokeTest extends Extension {
  enable() {
    this.run().catch(error => logError(error, 'SPOTLIGHT FAIL'))
      .finally(() => global.context.terminate());
  }

  disable() {}

  async run() {
    await wait(1800);
    Main.overview.hide();
    await wait(500);
    const sl = Main.overview.searchLight;
    const seat = (global.stage.context?.get_backend() ?? Clutter.get_default_backend()).get_default_seat();
    const keyboard = seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
    const key = (symbol, pressed) => keyboard.notify_keyval(GLib.get_monotonic_time(),
      symbol, pressed ? Clutter.KeyState.PRESSED : Clutter.KeyState.RELEASED);
    const tap = symbol => {
      key(symbol, true);
      key(symbol, false);
    };
    const toggle = () => {
      key(Clutter.KEY_Super_L, true);
      tap(Clutter.KEY_space);
      key(Clutter.KEY_Super_L, false);
    };
    const focused = () => sl._entry?.contains(global.stage.get_key_focus());
    for (const layout of [true, false]) {
      sl._settings.set_boolean('spotlight-layout', layout);
      await wait(100);
      toggle();
      await wait(45);
      check(sl._entry && !!sl._spot === layout, 'layout unavailable');
      global.stage.set_key_focus(null);
      await wait(350);
      check(!sl._visible && !sl._animSeq && !sl._glass?.timer, 'stale animation');
      toggle();
      await wait(450);
      check(focused() && sl.mainContainer.opacity === 255, 'invisible after reopen');
      tap(Clutter.KEY_t);
      await wait(300);
      const sources = getInputSourceManager();
      const before = sources.currentSource.id;
      key(Clutter.KEY_Control_L, true);
      await wait(45);
      tap(Clutter.KEY_space);
      await wait(280);
      key(Clutter.KEY_Control_L, false);
      await wait(450);
      check(sources.currentSource.id !== before, 'input source unchanged');
      check(focused() && sl._entry.get_text() === 't', 'lost query or focus');
      if (layout) {
        const offsets = sl._spot.rows.map(({ button }) =>
          button.get_child().get_first_child().get_transformed_position()[0]);
        check(offsets.length && offsets.every(x => Math.abs(x - offsets[0]) < 1 &&
          x - sl.mainContainer.x < 55 * sl.scaleFactor), 'icons not left aligned');
        tap(Clutter.KEY_Escape);
        await wait(100);
        check(focused() && !sl._spot.scroll.visible, 'Escape should clear results');
        const spot = sl._spot;
        sl._entry.text = 'a';
        check(spot.mode === 'all' && spot.query === 'a', 'bare a changed mode');
        sl._entry.text = 'a ';
        check(spot.mode === 'apps' && !spot.rows.length && spot.status, 'app prefix');
        sl._entry.text = 'a   SpotlightProbe';
        for (let i = 0; i < 60 && spot.pending; i++) await wait(50);
        check(spot.terms.join(' ') === 'SpotlightProbe' && spot.rows.length === 1 &&
          spot.rows[0].meta.id === 'spotlight-probe.desktop', 'app search');
        spot.chooseMode('files');
        check(spot.mode === 'files' && sl._entry.text === 'SpotlightProbe', 'remove app prefix');
        spot.chooseMode('all');
        sl._entry.text = 'a test';
        sl._entry.text = 'audio';
        check(spot.mode === 'all' && spot.query === 'audio', 'prefix removal');
        sl._entry.text = '';
        tap(Clutter.KEY_Tab);
        await wait(120);
        check(spot.picking && spot.rows.length === 5, 'missing mode picker');
        tap(Clutter.KEY_Down);
        tap(Clutter.KEY_Return);
        await wait(100);
        check(spot.mode === 'apps' && focused(), 'app selection failed');
        sl._entry.text = 'f ';
        await wait(100);
        check(spot.mode === 'files' && !spot.rows.length, 'file prefix');
        if (spot.files.bin) {
          const dir = GLib.get_home_dir() + '/Documents/中文 笔记';
          const query = async (text, count) => {
            sl._entry.text = text;
            for (let i = 0; i < 60 && spot.pending; i++) await wait(50);
            check(spot.mode === 'files' && !spot.pending && spot.rows.length === count, text);
          };
          await query('f Brief', 2);
          await query('f *.pdf ~/Documents/中文 笔记', 1);
          check(spot.rows[0].meta.id === dir + '/Project Brief.pdf', 'wrong directory');
          await query('f "Project Brief" "Documents/中文 笔记"', 1);
          await query('f ^Project.*\\.pdf$ ' + dir, 1);
          await query('f *.pdf ~/missing', 0);
          check(spot.status, 'missing directory must not fall back to home');
        }
        sl._entry.text = '=2+2';
        check(spot.mode === 'calc', 'calculator prefix');
        sl._entry.text = '';
        check(spot.mode === 'apps', 'previous mode not restored');
        sl._entry.text = 'r';
        check(spot.mode === 'apps', 'bare r changed mode');
        sl._entry.text = 'r ';
        check(spot.mode === 'run' && !spot.rows.length && !spot.request, 'empty command');
        sl._entry.text = 'r /missing-search-light-command';
        tap(Clutter.KEY_Return);
        await wait(150);
        check(spot.status && sl._visible, 'missing command did not show error');
        const path = GLib.get_home_dir() + '/quoted path';
        sl._entry.text = 'r   /usr/bin/touch "' + path + '"';
        check(!spot.request && spot.rows.length === 1 &&
          !GLib.file_test(path, GLib.FileTest.EXISTS), 'command ran while typing');
        tap(Clutter.KEY_Return);
        await wait(400);
        check(!sl._visible && GLib.file_test(path, GLib.FileTest.EXISTS), 'quoted command');
        toggle();
        await wait(350);
        sl._entry.text = 'r lg';
        tap(Clutter.KEY_Return);
        await wait(450);
        const lg = Main.createLookingGlass();
        check(!sl._visible && lg.visible, 'Looking Glass did not open');
        lg.close();
        await wait(500);
        toggle();
        await wait(350);
      }
      toggle();
      await wait(300);
      check(!sl._visible && !sl._entry, 'shortcut did not close');
    }
    console.log('SPOTLIGHT PASS');
  }
}
