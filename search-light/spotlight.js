// SPDX-License-Identifier: GPL-2.0-or-later
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { trySpawnCommandLine } from 'resource:///org/gnome/shell/misc/util.js';
import { FileSearch } from './fileSearch.js';
import * as SystemActions from 'resource:///org/gnome/shell/misc/systemActions.js';
import { ensureActorVisibleInScrollView } from 'resource:///org/gnome/shell/misc/animationUtils.js';
import { gettext as _ } from 'resource:///org/gnome/shell/extensions/extension.js';

const modes = [
  { id: 'all', icon: 'edit-find-symbolic', label: 'All' },
  { id: 'apps', icon: 'view-grid-symbolic', label: 'Applications', prefix: /^a\s+/u, hint: 'a  …' },
  { id: 'files', icon: 'folder-symbolic', label: 'Files', prefix: /^f\s+/u, hint: 'f  …' },
  { id: 'calc', icon: 'accessories-calculator-symbolic', label: 'Calculator', prefix: /^[=＝]\s*/u, hint: '=' },
  { id: 'run', icon: 'system-run-symbolic', label: 'Run Command', prefix: /^r\s+/u, hint: 'r  …' },
];
const calculatorId = 'org.gnome.Calculator.desktop';
const center = Clutter.ActorAlign.CENTER;
const vertical = 'orientation' in St.BoxLayout.prototype
  ? { orientation: Clutter.Orientation.VERTICAL } : { vertical: true };

// One instance per opening. Keep the overview's own actors and focus chain intact.
export class Spotlight {
  constructor(container, providers, resize, close) {
    this.files = new FileSearch();
    this.providers = providers.map(p =>
      this.files.bin && p.id === 'org.gnome.Nautilus.desktop' ? this.files : p);
    this.mode = 'all';
    this.selectedMode = 'all';
    this.picking = false;
    this.resize = resize;
    this.close = close;
    this.rows = [];
    this.entry = new St.Entry({
      hint_text: _('Search'), can_focus: true, x_expand: true,
      style_class: 'spot-entry',
    });
    const selector = new St.BoxLayout({
      style_class: 'spot-selector', track_hover: true, reactive: true,
      accessible_name: _('Choose search mode'),
    });
    this.modeIcon = new St.Icon({ icon_name: modes[0].icon, icon_size: 24 });
    this.chevron = new St.Icon({ icon_name: 'pan-down-symbolic', icon_size: 12 });
    selector.add_child(this.modeIcon);
    selector.add_child(this.chevron);
    this.entry.set_primary_icon(selector);
    this.entry.connect('primary-icon-clicked', () => this.togglePicker());
    this.entry.connect('secondary-icon-clicked', () => this.clear());
    this.entry.clutter_text.connect('text-changed', () => this.changed());
    this.entry.clutter_text.connect('key-press-event', (_, event) => this.key(event));
    this.list = new St.BoxLayout({ ...vertical, style_class: 'spot-list' });
    this.scroll = new St.ScrollView({
      visible: false, y_expand: true, overlay_scrollbars: true,
      hscrollbar_policy: St.PolicyType.NEVER, child: this.list,
    });
    container.add_child(this.entry);
    container.add_child(this.scroll);
  }

  cancel() {
    if (this.timeout) GLib.Source.remove(this.timeout);
    this.timeout = 0;
    this.request?.cancel();
    this.request = null;
  }

  destroy() {
    this.cancel();
    this.entry.destroy();
    this.scroll.destroy();
  }

  clear() {
    this.entry.set_text('');
    this.entry.clutter_text.grab_key_focus();
  }

  togglePicker() {
    this.picking = !this.picking;
    this.chevron.icon_name = this.picking ? 'pan-up-symbolic' : 'pan-down-symbolic';
    this.entry.clutter_text.grab_key_focus();
    this.render();
  }

  chooseMode(id) {
    this.selectedMode = id;
    if (this.command && this.command.id !== id)
      this.entry.set_text(this.query);
    else
      this.changed();
    this.entry.clutter_text.grab_key_focus();
    this.entry.clutter_text.set_cursor_position(-1);
  }

  sources() {
    switch (this.mode) {
      case 'run': return [];
      case 'apps': return this.providers.filter(p => p.id === 'applications');
      case 'files': return [this.files];
      case 'calc': return this.providers.filter(p => p.id === calculatorId);
      default: return this.providers;
    }
  }

  changed() {
    this.cancel();
    this.picking = false;
    this.chevron.icon_name = 'pan-down-symbolic';
    const raw = this.entry.get_text().trimStart();
    this.command = modes.find(item => item.prefix?.test(raw));
    const mode = this.command ?? modes.find(item => item.id === this.selectedMode);
    this.mode = mode.id;
    this.modeIcon.icon_name = mode.icon;
    this.entry.hint_text = this.mode === 'all' ? _('Search') : _(mode.label);
    const query = (this.command ? raw.replace(this.command.prefix, '') : raw).trimEnd();
    this.query = query;
    const sources = this.sources();
    this.status = null;
    if (this.mode === 'run' && !query) this.status = _('Enter a command');
    if (this.command?.id === 'apps' && !query) this.status = _('Enter an application name');
    if (this.command?.id === 'files' && !query) this.status = _('f pattern [directory]');
    if (this.mode === 'files' && !this.files.bin) this.status = _('Install fd to search files');
    if (this.mode === 'calc' && !sources.length)
      this.status = _('Enable Calculator in GNOME Search settings');
    if (this.command?.id === 'calc' && !query && !this.status) this.status = _('Enter an expression');
    this.entry.set_secondary_icon(raw ? new St.Icon({
      icon_name: 'edit-clear-symbolic', icon_size: 16,
    }) : null);
    this.terms = query ? query.split(/\s+/) : [];
    this.groups = new Map();
    this.pending = sources.length;
    this.chosen = null;
    this.render();
    if (!query || this.status || this.mode === 'run') return;

    const request = new Gio.Cancellable();
    this.request = request;
    // Local app matches arrive immediately, other providers follow a short pause.
    const remote = sources.filter(p => p.isRemoteProvider || p === this.files);
    for (const provider of sources)
      if (!remote.includes(provider)) this.search(provider, request);
    if (remote.length) {
      this.timeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, this.mode === 'all' ? 150 : 65, () => {
        this.timeout = 0;
        for (const provider of remote) this.search(provider, request);
        return GLib.SOURCE_REMOVE;
      });
    }
  }

  async search(provider, request) {
    try {
      let ids = provider === this.files
        ? await provider.getInitialResultSet(this.query, request, this.command?.id === 'files')
        : await provider.getInitialResultSet(this.terms, request);
      if (this.mode === 'apps') ids = ids.filter(id => id.endsWith('.desktop'));
      if (request !== this.request || !ids.length) return;
      const limit = this.mode === 'all' ? (provider.isRemoteProvider ? 4 : 6) : 12;
      const filtered = provider.filterResults?.(ids, limit) ?? ids.slice(0, limit);
      let metas = await provider.getResultMetas(filtered, request);
      if (request !== this.request) return;
      if (this.mode === 'calc') {
        const answer = metas.find(m => m.clipboardText)?.clipboardText ??
          metas[0]?.description?.replace(/^\s*=\s*/, '');
        metas = answer ? [{
          id: answer, name: answer, clipboardText: answer,
          createIcon: size => new St.Icon({ icon_name: 'accessories-calculator-symbolic', icon_size: size }),
        }] : [];
      }
      if (request === this.request && metas.length)
        this.groups.set(provider, metas);
    } catch (e) {
      if (!request.is_cancelled()) {
        if (provider === this.files) {
          if (this.mode === 'files') this.status = _('Check the file pattern or directory');
        } else {
          console.warn('Search Light provider', provider.id, e.message);
        }
      }
    } finally {
      if (request === this.request) {
        this.pending--;
        if (!this.picking && (this.groups.has(provider) || (!this.pending && !this.rows.length)))
          this.render();
      }
    }
  }

  render() {
    this.list.destroy_all_children();
    this.rows = [];
    this.scroll.visible = this.picking || !!this.status || !!this.terms?.length;
    if (this.picking) {
      for (const item of modes) {
        this.addRow(null, {
          id: item.id, name: _(item.label), hint: item.hint,
          createIcon: () => new St.Icon({ icon_name: item.icon, icon_size: 21 }),
        });
      }
      this.select(modes.findIndex(m => m.id === this.mode));
      this.resize();
      return;
    }
    if (this.scroll.visible) {
      if (this.mode === 'run' && this.query && !this.status) {
        this.addRow(null, {
          id: 'run', name: this.query,
          createIcon: size => new St.Icon({ icon_name: 'system-run-symbolic', icon_size: size }),
        });
      }
      for (const provider of this.sources()) {
        for (const meta of this.groups.get(provider) ?? []) {
          if (meta?.name && meta.id) this.addRow(provider, meta);
        }
      }
      if (!this.rows.length) {
        this.list.add_child(new St.Label({
          text: this.status ?? (this.pending ? _('Searching…') :
            this.mode === 'calc' ? _('Check the expression') : _('No results')),
          style_class: 'spot-status', x_align: center,
        }));
      }
      const index = this.rows.findIndex(row => row.meta === this.chosen);
      this.select(Math.max(0, index));
    }
    this.resize();
  }

  addRow(provider, meta) {
    const button = new St.Button({
      style_class: 'spot-row', track_hover: true, reactive: true,
      x_expand: true, accessible_name: meta.name,
    });
    const line = new St.BoxLayout({
      style_class: 'spot-line', x_expand: true, x_align: Clutter.ActorAlign.FILL,
    });
    const size = 28;
    let icon;
    try {
      icon = meta.createIcon?.(size);
    } catch { /* Some remote providers do not return usable icons. */ }
    line.add_child(new St.Bin({
      style_class: 'spot-icon', y_align: center,
      child: icon ?? new St.Icon({ icon_name: 'edit-find-symbolic', icon_size: size }),
    }));
    line.add_child(new St.Label({
      text: meta.name, style_class: 'spot-title', y_align: center, x_expand: true,
    }));
    let source;
    if (this.picking) source = meta.id === this.mode ? '✓' : (meta.hint ?? '');
    else if (this.mode === 'run') source = _('Run Command');
    else if (this.mode === 'calc') source = _('Copy result');
    else if (provider === this.files) source = meta.description;
    else source = provider.appInfo?.get_display_name() ??
      (meta.id.endsWith('.desktop') ? _('Application') : _('System'));
    line.add_child(new St.Label({ text: source, style_class: 'spot-source', y_align: center }));
    const enter = new St.Label({ text: '↵', style_class: 'spot-enter', y_align: center, opacity: 0 });
    line.add_child(enter);
    button.set_child(line);
    const row = { provider, meta, button, enter };
    button.connect('clicked', () => this.open(row));
    if (meta.description) button.accessible_name = meta.name + ' — ' + meta.description;
    this.list.add_child(button);
    this.rows.push(row);
  }

  select(index, keyboard = false) {
    this.index = index;
    this.rows.forEach(({ button, enter }, i) => {
      if (index === i) button.add_style_pseudo_class('selected');
      else button.remove_style_pseudo_class('selected');
      enter.opacity = index === i ? 255 : 0;
    });
    if (keyboard) {
      this.chosen = this.rows[index].meta;
      ensureActorVisibleInScrollView(this.scroll, this.rows[index].button);
    }
  }

  key(event) {
    if (this.entry.clutter_text.has_preedit?.()) return Clutter.EVENT_PROPAGATE;
    const mods = Clutter.ModifierType;
    if (event.get_state() & (mods.CONTROL_MASK | mods.MOD1_MASK | mods.SUPER_MASK))
      return Clutter.EVENT_PROPAGATE;
    const key = event.get_key_symbol();
    const count = this.rows.length;
    if (key === Clutter.KEY_Tab) {
      this.togglePicker();
    } else if (key === Clutter.KEY_Escape) {
      if (this.picking) {
        this.togglePicker();
        return Clutter.EVENT_STOP;
      }
      if (this.entry.get_text()) this.clear();
      else this.close();
    } else if (count && (key === Clutter.KEY_Down || key === Clutter.KEY_Up)) {
      this.select((this.index + (key === Clutter.KEY_Down ? 1 : -1) + count) % count, true);
    } else if (count && (key === Clutter.KEY_Return || key === Clutter.KEY_KP_Enter)) {
      this.open(this.rows[this.index]);
    } else {
      return Clutter.EVENT_PROPAGATE;
    }
    return Clutter.EVENT_STOP;
  }

  runCommand() {
    const command = this.query;
    if (!command) return;
    const lockdown = new Gio.Settings({ schema_id: 'org.gnome.desktop.lockdown' });
    if (lockdown.get_boolean('disable-command-line')) {
      this.status = _('Command execution is disabled');
    } else if (command === 'lg') {
      if (global.settings.get_boolean('development-tools')) {
        this.close();
        Main.createLookingGlass().open();
        return;
      }
      this.status = _('Developer tools are disabled');
    } else {
      try {
        // Parse quoted arguments like Alt+F2, without an implicit shell.
        trySpawnCommandLine(command);
        this.close();
        return;
      } catch (error) {
        this.status = error.message;
      }
    }
    this.render();
  }

  open({ provider, meta }) {
    if (this.picking) {
      this.chooseMode(meta.id);
      return;
    }
    if (this.mode === 'run') {
      this.runCommand();
      return;
    }
    if (this.mode === 'calc') {
      St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, meta.clipboardText);
      this.close();
      return;
    }
    const terms = this.terms;
    this.close();
    if (provider.activateResult) {
      provider.activateResult(meta.id, terms, global.get_current_time());
      if (meta.clipboardText)
        St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, meta.clipboardText);
    } else if (provider.id === 'applications') {
      if (meta.id.endsWith('.desktop')) Shell.AppSystem.get_default().lookup_app(meta.id)?.activate();
      else SystemActions.getDefault().activateAction(meta.id);
    }
  }
}
