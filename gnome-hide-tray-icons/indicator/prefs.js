// -*- mode: js2; indent-tabs-mode: nil; js2-basic-offset: 4 -*-

/* exported init, buildPrefsWidget */

import Gtk from 'gi://Gtk';  // will be removed
import Gdk from 'gi://Gdk';
import * as GeneralPreferences from './preferences/generalPage.js';
import * as CustomIconPreferences from './preferences/customIconPage.js';

const SettingsKey = {
    LEGACY_TRAY_ENABLED: 'legacy-tray-enabled',
    COMPACT_MODE_ENABLED: 'compact-mode-enabled',
    ICON_SIZE: 'icon-size',
    ICON_OPACITY: 'icon-opacity',
    ICON_SATURATION: 'icon-saturation',
    ICON_BRIGHTNESS: 'icon-brightness',
    ICON_CONTRAST: 'icon-contrast',
    TRAY_POS: 'tray-pos',
    CUSTOM_ICONS: 'custom-icons',
};

export function addIndicatorPages(window, extension) {
    const theme = Gtk.IconTheme.get_for_display(Gdk.Display.get_default());
    const icons = extension.path + '/indicator/icons';
    if (!theme.get_search_path().includes(icons))
        theme.add_search_path(icons);
    const settings = extension.getSettings('org.gnome.shell.extensions.zorin-appindicator');
    window.add(new GeneralPreferences.GeneralPage(settings, SettingsKey));
    window.add(new CustomIconPreferences.CustomIconPage(settings, SettingsKey));
}
