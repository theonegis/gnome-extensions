// SPDX-License-Identifier: GPL-3.0-or-later
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import {classify, remember} from './text.js';

const CLIP = Meta.SelectionType.SELECTION_CLIPBOARD;
const LIMIT = 1024 * 1024;

export default class ClipboardManager extends Extension {
    enable() {
        this.settings = this.getSettings();
        this.history = [];
        this.selection = global.display.get_selection();
        this.helper = GLib.find_program_in_path('wl-copy');
        this.button = new PanelMenu.Button(0.5, '剪贴板');
        this.button.add_child(new St.Icon({icon_name: 'edit-paste-symbolic',
            style_class: 'system-status-icon'}));
        const keyboard = Main.panel.statusArea.keyboard?.container;
        const index = Main.panel._rightBox.get_children().indexOf(keyboard);
        Main.panel.addToStatusArea(this.uuid, this.button, Math.max(0, index), 'right');
        // PopupMenu refuses to open an empty menu. Keep a non-sensitive
        // placeholder between openings and discard previews on close.
        const reset = () => {
            this.button.menu.removeAll();
            this.button.menu.addMenuItem(new PopupMenu.PopupMenuItem('剪贴板', {reactive: false}));
        };
        reset();
        this.menuId = this.button.menu.connect('open-state-changed', (_, open) => {
            if (open) this.render();
            else reset();
        });
        this.changeId = this.settings.connect('changed', () => {
            this.history = this.settings.get_boolean('record')
                ? this.history.slice(0, this.settings.get_int('history-size')) : [];
            if (this.button.menu.isOpen) this.button.menu.close();
        });
        this.ownerId = this.selection.connect('owner-changed', (_, type, owner) => {
            if (type !== CLIP) return;
            this.pending?.cancel();
            this.pending = null;
            if (!owner || Main.sessionMode.isLocked) return;
            const info = classify(owner.get_mimetypes());
            if (!info || (!this.settings.get_boolean('record') &&
                !(info.bridge && this.settings.get_boolean('bridge')))) return;
            this.read(info);
        });
    }

    read(info) {
        const request = new Gio.Cancellable();
        this.pending = request;
        const output = Gio.MemoryOutputStream.new_resizable();
        const timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 2500, () => {
            request.cancel();
            return GLib.SOURCE_REMOVE;
        });
        this.selection.transfer_async(CLIP, info.mime, LIMIT + 1, output, request, (source, result) => {
            try {
                source.transfer_finish(result);
                output.close(null);
                if (this.pending !== request || request.is_cancelled()) return;
                const bytes = output.steal_as_bytes();
                if (!bytes.get_size() || bytes.get_size() > LIMIT) return;
                const text = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(bytes.get_data());
                if (text.includes('\0')) return;
                if (this.settings.get_boolean('record'))
                    this.history = remember(this.history, text, this.settings.get_int('history-size'));
                if (info.bridge && this.settings.get_boolean('bridge') && this.helper)
                    this.copy(text, null, bytes);
            } catch {
                // Owners may vanish mid-transfer. Never log clipboard data.
            } finally {
                if (GLib.MainContext.default().find_source_by_id(timer)) GLib.Source.remove(timer);
                if (this.pending === request) this.pending = null;
            }
        });
    }

    paste(text) {
        const target = global.display.focus_window;
        this.button.menu.close();
        if (!target) return;
        if (this.pasteTimer) GLib.Source.remove(this.pasteTimer);
        this.pasteTimer = 0;
        this.copy(text, () => {
            if (!this.button) return;
            this.pasteTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 180, () => {
                this.pasteTimer = 0;
                St.Clipboard.get_default().get_text(St.ClipboardType.CLIPBOARD, (_, value) => {
                    if (value === text) this.sendPaste(target);
                });
                return GLib.SOURCE_REMOVE;
            });
        });
    }

    sendPaste(target) {
        if (!this.button || Main.sessionMode.isLocked || Main.modalCount ||
            global.display.focus_window !== target || (global.stage.get_key_focus() && global.stage.get_key_focus() !== global.stage)) return;
        const seat = (global.stage.context?.get_backend() ?? Clutter.get_default_backend()).get_default_seat();
        this.keyboard ??= seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
        const key = (symbol, pressed) => this.keyboard.notify_keyval(GLib.get_monotonic_time(),
            symbol, pressed ? Clutter.KeyState.PRESSED : Clutter.KeyState.RELEASED);
        const modifier = /terminal|warp|kitty|alacritty|wezterm/i.test(target.get_wm_class() ?? '')
            ? Clutter.KEY_Shift_L : Clutter.KEY_Control_L;
        const symbol = modifier === Clutter.KEY_Shift_L ? Clutter.KEY_Insert : Clutter.KEY_v;
        key(modifier, true);
        key(symbol, true);
        key(symbol, false);
        key(modifier, false);
    }

    copy(text, done, bytes = null) {
        if (!this.helper) {
            St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, text);
            done?.();
            return;
        }
        try {
            const p = Gio.Subprocess.new([this.helper, '--type', 'text/plain'],
                Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
            p.communicate_async(bytes ?? new GLib.Bytes(new TextEncoder().encode(text)), null, (proc, res) => {
                try { proc.communicate_finish(res); } catch { return; }
                if (proc.get_successful()) done?.();
            });
        } catch {
            Main.notify('剪贴板', '无法启动 wl-copy');
        }
    }

    render() {
        const menu = this.button.menu;
        menu.removeAll();
        const record = this.settings.get_boolean('record');
        if (!this.history.length)
            menu.addMenuItem(new PopupMenu.PopupMenuItem(record ? '暂无文本记录' : '已暂停记录', {reactive: false}));
        const list = new PopupMenu.PopupMenuSection();
        const scroll = new St.ScrollView({style: 'max-height: 380px;', overlay_scrollbars: true});
        scroll.set_policy(St.PolicyType.NEVER, St.PolicyType.AUTOMATIC);
        scroll.set_child(list.actor);
        const section = new PopupMenu.PopupBaseMenuItem({reactive: false, can_focus: false});
        scroll.x_expand = true;
        section.add_child(scroll);
        menu.addMenuItem(section);
        for (const text of this.history) {
            const preview = text.slice(0, 140).replace(/\s+/g, ' ').trim() || '（空白文本）';
            const row = new PopupMenu.PopupMenuItem(preview);
            row.label.x_expand = true;
            row.label.set_style('max-width: 330px;');
            const paste = new St.Button({accessible_name: '粘贴为纯文本', can_focus: true,
                style_class: 'button', style: 'padding: 4px 8px;', child: new St.Label({text: '纯文本粘贴'})});
            paste.connect('clicked', () => this.paste(text));
            row.add_child(paste);
            row.connect('activate', () => {
                menu.close();
                this.copy(text);
            });
            list.addMenuItem(row);
        }
        menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        menu.addAction(record ? '暂停并清空记录' : '恢复记录',
            () => this.settings.set_boolean('record', !record));
        menu.addAction('清空历史', () => { this.history = []; });
        menu.addAction('设置', () => this.openPreferences());
    }

    disable() {
        this.selection.disconnect(this.ownerId);
        this.pending?.cancel();
        this.pending = null;
        this.settings.disconnect(this.changeId);
        this.button.menu.disconnect(this.menuId);
        if (this.pasteTimer) GLib.Source.remove(this.pasteTimer);
        this.pasteTimer = 0;
        this.keyboard = null;
        this.button.destroy();
        this.history = [];
        this.button = this.selection = this.settings = null;
    }
}
