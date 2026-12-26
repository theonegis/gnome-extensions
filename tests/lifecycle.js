import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

function wait(ms) {
  return new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
    resolve();
    return GLib.SOURCE_REMOVE;
  }));
}

export default class LifecycleTest extends Extension {
  enable() {
    this.run().catch(error => logError(error, 'RWC FAIL'))
      .finally(() => global.context.terminate());
  }

  disable() {}

  async run() {
    await wait(1800);
    Main.overview.hide();
    await wait(500);
    const extension = Main.extensionManager.lookup('rounded-window-corners@yilozt');
    const settings = extension.stateObj.getSettings();
    settings.set_boolean('skip-libadwaita-app', false);
    const tracker = extension.stateObj._window_actor_tracker;
    const findWindow = () => global.get_window_actors().find(
      actor => actor.meta_window?.title === 'WindowProbe');

    for (let i = 0; i < 3; i++) {
      Gio.Subprocess.new(['zenity', '--info', '--title=WindowProbe', '--text=Test',
        '--timeout=8'], Gio.SubprocessFlags.NONE);
      for (let j = 0; j < 50 && !findWindow(); j++) await wait(80);
      await wait(300);
      const actor = findWindow();
      if (!actor?.__rwc_rounded_window_info?.shadow)
        throw new Error('Expected a shadow on the test window');
      if (i === 0) {
        Main.overview.show();
        await wait(550);
        Main.overview.hide();
        await wait(550);
      }
      actor.meta_window.delete(global.get_current_time());
      await wait(650);
      if (findWindow() || tracker.windows.has(actor))
        throw new Error('Closed window still tracked');
    }
    console.log('RWC PASS');
  }
}
