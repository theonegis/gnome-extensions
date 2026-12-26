// This file is part of the AppIndicator/KStatusNotifierItem GNOME Shell extension
//
// This program is free software; you can redistribute it and/or
// modify it under the terms of the GNU General Public License
// as published by the Free Software Foundation; either version 2
// of the License, or (at your option) any later version.
//
// This program is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU General Public License for more details.
//
// You should have received a copy of the GNU General Public License
// along with this program; if not, write to the Free Software
// Foundation, Inc., 51 Franklin Street, Fifth Floor, Boston, MA  02110-1301, USA.

import {StatusNotifierWatcher, WATCHER_BUS_NAME} from './statusNotifierWatcher.js';
import * as Interfaces from './interfaces.js';
import {TrayIconsManager} from './trayIconsManager.js';
import {NameWatcher} from './util.js';
import {Logger} from './logger.js';
import {SettingsManager} from './settingsManager.js';

// Wait for the previous host to release its D-Bus name, including during
// rapid lock/unlock cycles. Never export two watchers on the Shell connection.
export class IndicatorHost {
    constructor(extension, onAdded) {
        Logger.init(extension);
        const dir = extension.dir.get_child('indicator');
        Interfaces.initialize({dir});
        SettingsManager.initialize(extension, onAdded);
        this._path = dir.get_path();
        this._signals = ['enabled-extensions', 'disabled-extensions'].map(key =>
            global.settings.connect('changed::' + key, () => this._sync()));
        this._sync();
    }

    _sync() {
        // Shell loads user extensions before system extensions. A vacant
        // name at login alone doesn't mean the Zorin provider is disabled.
        const system = 'zorin-appindicator@zorinos.com';
        if (global.settings.get_strv('enabled-extensions').includes(system) &&
            !global.settings.get_strv('disabled-extensions').includes(system)) {
            this._stop();
            return;
        }
        if (this._watch)
            return;

        const watch = this._watch = new NameWatcher(WATCHER_BUS_NAME);
        watch.connect('vanished', () => {
            if (this._watch === watch && !this._host) {
                this._host = new StatusNotifierWatcher({path: this._path}, watch);
                TrayIconsManager.initialize();
            }
        });
    }

    _stop() {
        this._watch?.destroy();
        this._watch = null;
        if (this._host) {
            TrayIconsManager.destroy();
            this._host.destroy();
            this._host = null;
        }
    }

    destroy() {
        this._signals.forEach(id => global.settings.disconnect(id));
        this._stop();
        SettingsManager.destroy();
        Interfaces.destroy();
    }
}
