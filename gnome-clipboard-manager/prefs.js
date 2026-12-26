import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

export default class Preferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const page = new Adw.PreferencesPage();
        const group = new Adw.PreferencesGroup({title: '剪贴板',
            description: '仅在内存中保留纯文本。关闭记录、锁屏或停用扩展时清空历史。未标记的密码也可能被记录。'});
        window.add(page);
        page.add(group);
        const size = Adw.SpinRow.new_with_range(1, 30, 1);
        size.title = '历史记录条数';
        settings.bind('history-size', size, 'value', Gio.SettingsBindFlags.DEFAULT);
        group.add(size);
        for (const [key, title] of [['record', '记录复制的文本'], ['bridge', '兼容 Wayland 和 XWayland 纯文本粘贴']]) {
            const row = new Adw.SwitchRow({title});
            settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
            group.add(row);
        }
    }
}
