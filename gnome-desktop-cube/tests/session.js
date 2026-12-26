// SPDX-License-Identifier: GPL-3.0-or-later
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

const wait = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
  resolve();
  return GLib.SOURCE_REMOVE;
}));

export default class Test extends Extension {
  enable() {
    this.run().catch(e => logError(e, 'CUBE TEST FAIL')).finally(() => global.context.terminate());
  }

  disable() {}

  async run() {
    await wait(1300);
    const active = id => Main.extensionManager.lookup(id)?.state === 1;
    const id = 'desktop-cube@tanzhenyu';
    if (!active(id) || active('zorin-desktop-cube@zorinos.com'))
      throw Error('Incorrect active cube');
    const cube = Main.extensionManager.lookup(id).stateObj;
    const settings = cube._settings;
    Main.overview.hide();
    await wait(600);
    for (const opacity of [200, 0, 255]) {
      settings.set_int('inactive-workpace-opacity', opacity);
      Main.overview.showApps();
      await wait(400);
      Main.overview.hide();
      await wait(400);
      Main.overview.show();
      await wait(400);
      Main.overview.hide();
      await wait(400);
    }
    for (const i of [1, 3, 0]) {
      global.workspace_manager.get_workspace_by_index(i).activate(global.get_current_time());
      await wait(550);
      if (global.workspace_manager.get_active_workspace_index() !== i)
        throw Error('Workspace switch failed');
    }
    console.log('CUBE TEST PASS');
  }
}
