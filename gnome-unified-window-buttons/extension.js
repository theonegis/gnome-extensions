// SPDX-License-Identifier: GPL-3.0-or-later
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

import {relativeRect, titleSource} from './surfaces.js';
import {installedApps, Selection} from './apps.js';
import {INITIAL, LIMIT, fittedScan, TitleDetector, PITCH, DIAMETER, ICON_SIZE, palette} from './controls.js';

function eligible(win) {
    if (!win || win.decorated !== false || win.get_window_type() !== Meta.WindowType.NORMAL ||
        win.is_override_redirect() || win.get_transient_for() || win.skip_taskbar ||
        win.is_fullscreen() || !win.can_close() || !win.can_minimize() || !win.can_maximize())
        return false;
    return true;
}

function maximized(win) {
    return win.is_maximized?.() ?? (win.get_maximized() === Meta.MaximizeFlags.BOTH);
}

function cancel(id) {
    if (id)
        GLib.Source.remove(id);
    return 0;
}

function plane(content) {
    const multi = content?.get_texture();
    return multi?.get_n_planes() === 1 ? multi.get_plane(0) : null;
}

function stageRect(actor) {
    const [x, y] = actor.get_transformed_position();
    const [width, height] = actor.get_transformed_size();
    return {x, y, width, height};
}

function windowLayers(actor, buffer) {
    const primary = actor.get_texture();
    const full = {x: 0, y: 0, width: buffer.width, height: buffer.height};
    const surfaces = [];
    function collect(parent) {
        for (const child of parent.get_children()) {
            // Ignore the extension's own controls and any other shell widgets.
            if (child instanceof St.Widget || !child.mapped || !child.opacity)
                continue;
            const content = child.get_content();
            if (content instanceof Meta.ShapedTexture)
                surfaces.push({child, content});
            collect(child);
        }
    }
    if (actor.meta_window.get_client_type() === Meta.WindowClientType.WAYLAND)
        collect(actor);

    // Preserve the original Mutter buffer mapping for ordinary windows,
    // XWayland, and compositors that don't expose a subsurface tree.
    if (!surfaces.length || (surfaces.length === 1 && surfaces[0].content === primary))
        return [{rect: full, texture: plane(primary)}];

    const window = stageRect(actor);
    if (!window.width || !window.height)
        return [];
    return surfaces.map(({child, content}) => ({
        rect: relativeRect(stageRect(child), window, buffer),
        texture: plane(content),
    }));
}

// Only read the title-bar region from the selected client's own texture.
function titleRegion(actor, win, scan) {
    const frame = win.get_frame_rect();
    const buffer = win.get_buffer_rect();
    const themeScale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
    if (frame.width < 350 * themeScale || frame.height < 180 * themeScale ||
        !buffer.width || !buffer.height || !actor.width)
        return null;

    return titleSource(windowLayers(actor, buffer), frame, buffer, themeScale, scan);
}

async function readTitle(source) {
    const {texture, x, y, width, height, geometry} = source;
    const stream = Gio.MemoryOutputStream.new_resizable();
    try {
        const pixbuf = await Shell.Screenshot.composite_to_stream(
            texture, x, y, width, height, 1, null, 0, 0, 1, stream);
        return {pixbuf, geometry};
    } finally {
        stream.close(null);
    }
}

function activate(win, action) {
    if (!eligible(win) || Main.overview.visible || Main.sessionMode.isLocked || Main.modalCount)
        return;
    if (action === 'close')
        win.delete(global.get_current_time());
    else if (action === 'minimize')
        win.minimize();
    else {
        const method = maximized(win) ? 'unmaximize' : 'maximize';
        // Mutter 49 dropped the direction argument.
        if (win.is_maximized)
            win[method]();
        else
            win[method](Meta.MaximizeFlags.BOTH);
    }
}

class Buttons {
    constructor(actor, win, sample) {
        const {layout, sx, sy, scale, themeScale, end, top, buffer} = sample;
        // On integer-scaled Wayland, Mutter applies an extra transform to
        // every child of the window actor. XWayland normally uses identity.
        const transform = actor.get_child_transform();
        const px = actor.width / buffer.width / sx / transform.get_x_scale();
        const py = actor.height / buffer.height / sy / transform.get_y_scale();
        const unit = scale * px;
        const {bg, width, height, inset} = layout;
        const pitch = PITCH * unit;
        const cover = Math.round(width * px);
        this.root = new St.Widget({
            name: 'unified-window-buttons',
            reactive: true, clip_to_allocation: true,
            x: Math.round((end - inset) * px) - cover, y: Math.round(top * py),
            width: cover, height: Math.round(height * py),
        });
        // Round inwards at real borders; leave no gap along flat edges.
        const [left, upper, right, lower] = layout.edges.map((value, i) =>
            Math.ceil(value * (i % 2 ? py : px)));
        this.mask = new St.Widget({
            reactive: false, x: left, y: upper,
            width: cover - left - right, height: this.root.height - upper - lower,
        });
        this.root.add_child(this.mask);
        const size = Math.round(DIAMETER * unit);
        this.items = ['minimize', maximized(win) ? 'restore' : 'maximize', 'close']
            .map((action, i) => {
                const button = new St.Button({
                    accessible_name: action, reactive: true, track_hover: true,
                    x: cover - Math.round((3 - i) * pitch), y: 0,
                    width: Math.round(pitch), height: this.root.height,
                });
                const circle = new St.Bin({
                    reactive: false, width: size, height: size,
                    x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER,
                    child: new St.Icon({
                        reactive: false, icon_name: 'window-' + action + '-symbolic',
                        x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER,
                        icon_size: Math.max(1, Math.round(ICON_SIZE * unit / themeScale)),
                    }),
                });
                button.set_child(circle);
                const style = () => {
                    const color = button.pressed ? this.colors.pressed :
                        button.hover ? this.colors.hover : 'transparent';
                    circle.style = 'border-radius: 999px; background-color: ' + color + ';';
                };
                button.connect('notify::hover', style);
                button.connect('notify::pressed', style);
                button.connect('clicked', () => activate(win, action));
                this.root.add_child(button);
                return {button, circle, style};
            });
        this.recolor(bg);
        actor.add_child(this.root);
        this.actor = actor;
        this.syncBackdrop();
    }

    syncBackdrop() {
        const children = this.actor.get_children();
        // Blur my Shell's static layer is a sibling behind the client. A
        // dynamic capture cannot be cloned here: it would sample the client.
        const source = children.find(c => c.name === 'bms-application-blurred-widget' &&
            typeof c.paintBlur === 'function');
        const client = source && children.find(c => c !== source && !(c instanceof St.Widget));
        if (this.source === source && this.client === client)
            return;
        this.detachBackdrop();
        if (!source || !client)
            return;

        // Cover the original glyphs with the *same* pre-blurred pixels first,
        // then blend the title colour once, at the client's opacity. Do not
        // composite a translucent mask directly on top of the native glyphs.
        this.client = client;
        this.source = source;
        const {x, y, width, height} = this.mask;
        const clip = new St.Widget({x, y, width, height, clip_to_allocation: true});
        const clone = new Clutter.Clone({
            source, translation_x: -this.root.x - x, translation_y: -this.root.y - y,
        });
        for (const property of ['x', 'y', 'scale-x', 'scale-y'])
            source.bind_property(property, clone, property, GObject.BindingFlags.SYNC_CREATE);
        clip.add_child(clone);
        this.root.insert_child_at_index(clip, 0);
        this.backdrop = clip;
        // BMS sets opacity on every direct child, even our overlay. Only
        // its solid colour layer should be translucent, never the backdrop.
        this.opacityId = this.root.connect('notify::opacity', () => {
            if (this.root.opacity !== 255)
                this.root.opacity = 255;
        });
        this.root.opacity = 255;
        const sync = () => {
            clip.visible = source.visible && client.opacity < 255;
            this.mask.opacity = clip.visible ? client.opacity : 255;
        };
        this.clientId = client.connect('notify::opacity', sync);
        this.visibleId = source.connect('notify::visible', sync);
        sync();
    }

    detachBackdrop() {
        if (!this.backdrop)
            return;
        this.root.disconnect(this.opacityId);
        this.client.disconnect(this.clientId);
        this.source.disconnect(this.visibleId);
        this.backdrop.destroy();
        this.backdrop = this.client = this.source = null;
        this.mask.opacity = 255;
    }

    recolor(bg) {
        const colors = palette(bg);
        if (colors.background === this.colors?.background)
            return;
        this.colors = colors;
        this.mask.style = 'background-color: ' + colors.background + ';';
        for (const {circle, style} of this.items) {
            circle.get_child().style = 'color: ' + colors.icon + ';';
            style();
        }
    }

    get index() {
        return this.items.findIndex(({button}) => button.hover);
    }

    destroy() {
        this.detachBackdrop();
        this.root.destroy();
    }
}

class WindowBinding {
    constructor(actor, desktopId, startup, removed) {
        this.actor = actor;
        this.desktopId = desktopId;
        this.win = actor.meta_window;
        this.removed = removed;
        this.connections = [];
        this.generation = 0;
        this.startup = startup;
        this.expiry = startup ? GLib.timeout_add(GLib.PRIORITY_DEFAULT, 8000, () => {
            this.expiry = 0;
            this.finishStartup();
            return GLib.SOURCE_REMOVE;
        }) : 0;
        this.timer = 0;
        this.buttons = null;
        this.detector = null;
        this.watch(actor, 'destroy', () => this.destroy());
        this.watch(this.win, 'unmanaged', () => this.destroy());
        for (const signal of ['notify::decorated', 'notify::fullscreen',
            'notify::maximized-horizontally', 'notify::maximized-vertically', 'size-changed'])
            this.watch(this.win, signal, () => this.refresh());
        for (const signal of ['child-added', 'child-removed'])
            this.watch(actor, signal, () => this.buttons?.syncBackdrop());
        this.watch(actor, 'notify::mapped', () => this.refresh());
        this.watch(this.win, 'notify::appears-focused', () => this.refresh(false));
        // A private app theme can change without a desktop setting change.
        // Coalesce client repaints. Never run a continuous polling loop.
        if (GObject.signal_lookup('damaged', Meta.WindowActor.$gtype)) {
            this.watch(actor, 'damaged', () => {
                if (!this.actor.mapped)
                    return;
                if (this.startup) {
                    if (this.pending)
                        this.dirty = true;
                    else if (!this.timer)
                        this.refresh(false, this.placeholder ? 100 : 48);
                } else if (!this.timer && !this.pending) {
                    this.refresh(false, 1500);
                }
            });
        }
        this.refresh();
    }

    watch(obj, signal, callback) {
        this.connections.push([obj, obj.connect(signal, callback)]);
    }

    finishStartup() {
        this.startup = false;
        this.expiry = cancel(this.expiry);
        this.removePlaceholder();
    }

    removePlaceholder() {
        this.placeholder?.destroy();
        this.placeholder = null;
    }

    // Web views often map an empty surface seconds before the UI arrives.
    // Keep just that blank corner visible until the first usable title crop.
    preview(sample) {
        if (!sample || this.seenContent)
            return;
        const bg = this.detector.blank;
        if (!bg) {
            this.seenContent = true;
            return;
        }
        if (this.placeholder)
            return;
        const {buffer, sx, sy, end, top, scale} = sample.geometry;
        // An expanded search must never enlarge the startup placeholder.
        const width = Math.min(sample.pixbuf.width, INITIAL.width * scale);
        const height = Math.min(sample.pixbuf.height, INITIAL.height * scale);
        const transform = this.actor.get_child_transform();
        const px = this.actor.width / buffer.width / sx / transform.get_x_scale();
        const py = this.actor.height / buffer.height / sy / transform.get_y_scale();
        this.placeholder = new St.Widget({
            reactive: false, x: Math.round((end - width) * px),
            y: Math.round(top * py), width: Math.round(width * px),
            height: Math.round(height * py),
            style: 'background-color: rgb(' + bg.join(',') + ');',
        });
        this.actor.add_child(this.placeholder);
    }

    clear() {
        this.removePlaceholder();
        const buttons = this.buttons;
        this.buttons = null;
        buttons?.destroy();
    }

    async findTitle(generation) {
        const scan = this.scan ?? INITIAL;
        let source = titleRegion(this.actor, this.win, scan);
        this.detector ??= new TitleDetector();
        // At most one fallback. Resolve the surface tree again after awaiting
        // readback so a new foreground layer cannot be sampled through.
        for (let pass = 0; source; pass++) {
            const sample = await readTitle(source);
            if (generation !== this.generation)
                return null;
            const {scale} = sample.geometry;
            const layout = this.detector.read(sample.pixbuf, scale);
            if (layout) {
                this.scan = fittedScan(layout, scale);
                return {...sample, layout};
            }
            // Keep failed searches at one read per retry. The native byte
            // comparison skips detection until this region changes.
            this.scan = LIMIT;
            if (pass || scan === LIMIT)
                return sample;
            const larger = titleRegion(this.actor, this.win, LIMIT);
            if (!larger || (larger.width <= source.width && larger.height <= source.height))
                return sample;
            source = larger;
        }
        return null;
    }

    refresh(clear = true, delay = this.startup ? 0 : 90) {
        const generation = ++this.generation;
        this.timer = cancel(this.timer);
        this.dirty = false;
        const active = this.actor.mapped && eligible(this.win);
        if (clear || !active) {
            this.scan = INITIAL;
            this.clear();
        }
        if (!active) {
            this.detector = null;
            return;
        }

        const schedule = (ms, attempt) => {
            this.timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
                this.timer = 0;
                this.pending = generation;
                this.findTitle(generation).then(sample => {
                    if (generation !== this.generation)
                        return;
                    if (!this.actor.mapped || !eligible(this.win)) {
                        this.clear();
                        this.detector = null;
                        return;
                    }
                    const layout = sample?.layout;
                    if (layout) {
                        const initial = this.startup;
                        this.finishStartup();
                        const {sx, sy, end, top, themeScale} = sample.geometry;
                        const geometry = [sx, sy, end, top, themeScale, layout.width,
                            layout.height, layout.inset, ...layout.edges, maximized(this.win)].join('/');
                        if (this.buttons && this.geometry === geometry) {
                            this.buttons.recolor(layout.bg);
                        } else {
                            this.clear();
                            this.buttons = new Buttons(this.actor, this.win,
                                {layout, ...sample.geometry});
                            this.geometry = geometry;
                        }
                        // Recheck once after client-side fade-in finishes.
                        if (initial)
                            this.refresh(false, 260);
                    } else if (this.startup) {
                        this.preview(sample);
                        if (this.seenContent && attempt >= 2) {
                            this.finishStartup();
                            schedule(300, 0);
                        } else if (this.seenContent || (!sample && attempt < 2)) {
                            schedule([32, 64][attempt], attempt + 1);
                        }
                    } else if (attempt < 2 && delay < 1500) {
                        schedule([300, 800][attempt], attempt + 1);
                    } else {
                        this.clear();
                    }
                }).catch(error => {
                    if (generation === this.generation) {
                        this.clear();
                        console.warn('Unified Window Buttons: ' + error.message);
                    }
                }).finally(() => {
                    if (this.pending === generation) {
                        this.pending = 0;
                        if (this.startup && this.dirty && !this.timer)
                            this.refresh(false, this.placeholder ? 100 : 48);
                    }
                });
                return GLib.SOURCE_REMOVE;
            });
        };
        schedule(delay, 0);
    }

    destroy() {
        if (!this.actor)
            return;
        this.generation++;
        this.finishStartup();
        this.timer = cancel(this.timer);
        for (const [obj, id] of this.connections)
            obj.disconnect(id);
        this.connections = [];
        this.clear();
        this.detector = null;
        this.removed(this.actor);
        this.actor = null;
        this.win = null;
    }
}

export default class UnifiedWindowButtons extends Extension {
    enable() {
        // Xorg sends events directly to clients even under reactive window
        // children. Never draw a shifted button over a live native target.
        if (Meta.is_wayland_compositor?.() === false)
            return;
        this._bindings = new Map();
        this._existing = new WeakSet(global.get_window_actors());
        this._settings = this.getSettings();
        this._tracker = Shell.WindowTracker.get_default();
        this._monitor = Gio.AppInfoMonitor.get();
        const update = (reload = false) => {
            const enabled = this._settings.get_strv('enabled-apps');
            if (!enabled.length)
                this._selection = null;
            else if (reload || !this._selection)
                this._selection = new Selection(installedApps(), enabled);
            else
                this._selection.setEnabled(enabled);
            this._syncWindows();
        };
        this._changed = this._settings.connect('changed::enabled-apps', () => update());
        this._installed = this._monitor.connect('changed', () => update(true));
        this._tracked = this._tracker.connect('tracked-windows-changed', () => this._syncWindows());
        this._map = global.window_manager.connect('map', (_, actor) => this._sync(actor));
        update();
        this._context = St.ThemeContext.get_for_stage(global.stage);
        this._theme = this._context.connect('notify::scale-factor', () => {
            for (const binding of this._bindings.values())
                binding.refresh();
        });
    }

    _syncWindows() {
        if (!this._selection?.enabled.size) {
            for (const binding of this._bindings.values())
                binding.destroy();
            return;
        }
        for (const actor of global.get_window_actors())
            this._sync(actor);
    }

    _sync(actor) {
        if (!this._selection?.enabled.size)
            return;
        const win = actor.meta_window;
        if (!win || win.get_window_type() !== Meta.WindowType.NORMAL || actor.is_destroyed())
            return;
        const app = this._tracker.get_window_app(win);
        const desktopId = this._selection.match(app?.get_id(), [
            win.get_gtk_application_id(), win.get_wm_class(), win.get_wm_class_instance(),
        ]);
        const binding = this._bindings.get(actor);
        if (binding?.desktopId === desktopId)
            return;
        binding?.destroy();
        if (desktopId) {
            this._bindings.set(actor, new WindowBinding(actor, desktopId, !this._existing.has(actor),
                a => this._bindings.delete(a)));
            this._existing.add(actor);
        }
    }

    disable() {
        if (!this._bindings)
            return;
        this._settings.disconnect(this._changed);
        this._monitor.disconnect(this._installed);
        this._tracker.disconnect(this._tracked);
        global.window_manager.disconnect(this._map);
        this._context.disconnect(this._theme);
        for (const binding of this._bindings.values())
            binding.destroy();
        this._bindings = null;
        this._selection = null;
        this._settings = null;
        this._monitor = null;
        this._tracker = null;
        this._context = null;
    }
}
