// SPDX-License-Identifier: GPL-3.0-or-later
import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {fillPicker} from './appPicker.js';

export default class UnifiedWindowButtonsPrefs extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        fillPicker(window, this.getSettings());
    }
}
