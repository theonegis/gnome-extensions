// imports.gi
import * as Clutter from 'gi://Clutter'
import * as Shell from 'gi://Shell'
import * as Meta from 'gi://Meta'

// local modules
import { _log } from '../utils/log.js'
import { settings } from '../utils/settings.js'
import { Connections } from '../utils/connections.js'
import { RoundedCornersManager } from '../manager/rounded_corners_manager.js'

// types, those import statements will be removed in output javascript files.
import { SchemasKeys } from '../utils/settings.js'
import { EffectManager } from '../utils/types.js'
import { ExtensionsWindowActor } from '../utils/types.js'
import { global } from '@global'
import * as Gio from 'gi://Gio'
import { shell_version } from '../utils/ui.js'

// --------------------------------------------------------------- [end imports]

export class WindowActorTracker {
  private effect_managers: EffectManager[] = []

  /**
   * connections store connect handles of GObject, so that we can call
   * disconnect_all() to disconnect all signals when extension disabled
   */
  private connections: Connections | null = null
  // Keep the original signal sources even if Mutter detaches the surface.
  private windows = new Map<Meta.WindowActor, Connections> ()

  // ---------------------------------------------------------- [public methods]

  private run (exec: (m: EffectManager) => void) {
    this.effect_managers.filter ((m) => m.enabled).forEach ((m) => exec (m))
  }

  /** Call When enable extension */
  enable () {
    this.connections = new Connections ()
    this.effect_managers = [new RoundedCornersManager ()]

    // watch settings
    this.connections.connect (
      settings ().g_settings,
      'changed',
      (_: Gio.Settings, key: string) =>
        this.run ((m) => m.on_settings_changed (key as SchemasKeys))
    )

    const wm = global.window_manager

    // Add effects to all windows when extensions enabled
    const window_actors = global.get_window_actors ()
    _log (`Windows count when enable: ${window_actors.length}`)
    for (const actor of window_actors) {
      this._add_effect (actor)
    }

    // Add effects when window opened
    this.connections.connect (
      global.display,
      'window-created',
      (_: Meta.Display, win: Meta.Window) => {
        this._add_effect (win.get_compositor_private ())
      }
    )

    this.connections.connect (
      wm,
      'switch-workspace',
      (_: Shell.WM, from: number, to: number) => {
        this.run ((m) => {
          const ws = global.workspace_manager.get_workspace_by_index (to)
          if (!m.on_switch_workspace) return
          for (const win of ws?.list_windows () ?? []) {
            m.on_switch_workspace (win.get_compositor_private ())
          }
        })
        _log (`Change WorkSpace ${from} -> ${to}`)
      }
    )

    // Connect 'minimized' signal
    this.connections.connect (
      wm,
      'minimize',
      (_: Shell.WM, actor: Meta.WindowActor) => {
        this.run ((m) => m.on_minimize (actor))
      }
    )

    // Restore visible of shadow when un-minimized
    this.connections.connect (
      wm,
      'unminimize',
      (_: Shell.WM, actor: Meta.WindowActor) => {
        // Handle visible of shader with Compiz alike magic lamp effect
        // After MagicLampUnminimizeEffect completed, then show shadow
        //
        // https://github.com/hermes83/compiz-alike-magic-lamp-effect
        const effect = actor.get_effect ('unminimize-magic-lamp-effect')
        if (effect) {
          type Effect = Clutter.Effect & { timerId: Clutter.Timeline }
          const timer_id = (effect as Effect).timerId

          const signals = this.windows.get (actor)
          if (!signals || !timer_id) return
          signals.disconnect (timer_id, 'new-frame')
          signals.connect (timer_id, 'new-frame', (source: Clutter.Timeline) => {
            // Effect completed when get_process() touch 1.0
            // Need show shadow here
            if (source.get_progress () > 0.98) {
              _log ('Handle Unminimize with Magic Lamp Effect')

              this.run ((m) => m.on_unminimize (actor))
              signals.disconnect (timer_id, 'new-frame')
            }
          })
          return
        }

        this.run ((m) => m.on_unminimize (actor))
      }
    )

    // Disconnect all signals of window when closed
    this.connections.connect (
      wm,
      'destroy',
      (_: Shell.WM, actor: Meta.WindowActor) => this._remove_effect (actor)
    )

    // When windows restacked, change order of shadow actor too
    this.connections.connect (global.display, 'restacked', () => {
      global.get_window_actors ().forEach ((actor) => {
        if (!actor.visible) {
          return
        }
        this.run ((m) => m.on_restacked (actor))
      })
    })
  }

  /** Call when extension is disabled */
  disable () {
    // Remove rounded effect and shadow actor for all windows
    for (const actor of this.windows.keys ()) this._remove_effect (actor)

    // Disconnect all signal
    this.connections?.disconnect_all ()
    this.connections = null
  }

  // ------------------------------------------------------- [private methods]
  /**
   * Add rounded corners effect and setup shadow actor for a window actor
   * @param actor - window to add effect
   */
  private _add_effect (actor: ExtensionsWindowActor) {
    const win = actor?.meta_window
    if (!win || this.windows.has (actor)) return
    const signals = new Connections ()
    this.windows.set (actor, signals)

    const actor_is_ready = () => {
      if (!actor.meta_window || !actor.first_child) return
      const texture = actor.get_texture ()
      if (!texture) return

      signals.connect (texture, 'size-changed', () => {
        if (actor.meta_window) this.run ((m) => m.on_size_changed (actor))
      })

      let width = actor.width
      let height = actor.height
      signals.connect (actor, 'notify::size', () => {
        if (actor.width === width && actor.height === height) return
        width = actor.width
        height = actor.height
        this.run ((m) => m.on_size_changed (actor))
      })

      if (shell_version () >= 43.1) {
        // let's update effects when surface size of window actor changed in the
        // first time. After Gnome 43.1, we need do this to make sure effects
        // works when wayland client opened.
        const surface = actor.first_child
        signals.connect (surface, 'notify::size', () => {
          signals.disconnect (surface, 'notify::size')
          this.run ((m) => m.on_size_changed (actor))
        })
      }

      // Update shadow actor when focus of window has changed.
      signals.connect (
        actor.meta_window,
        'notify::appears-focused',
        () => {
          this.run ((m) => m.on_focus_changed (actor))
        }
      )

      // When window is switch between different monitor,
      // 'workspace-changed' signal emit.
      signals.connect (actor.meta_window, 'workspace-changed', () => {
        this.run ((m) => m.on_focus_changed (actor))
      })

      // Update shadows and rounded corners bounds
      this.run ((m) => {
        m.on_add_effect (actor)
        m.on_size_changed (actor)
        m.on_focus_changed (actor)
      })
    }

    const wait_for_surface = () => {
      if (actor.first_child) {
        actor_is_ready ()
        return
      }
      signals.connect (actor, 'notify::first-child', () => {
        if (!actor.first_child) return
        signals.disconnect (actor, 'notify::first-child')
        actor_is_ready ()
      })
    }

    if (win.get_wm_class_instance () == null) {
      signals.connect (win, 'notify::wm-class', () => {
        if (win.get_wm_class_instance () == null) return
        signals.disconnect (win, 'notify::wm-class')
        wait_for_surface ()
      })
    } else {
      wait_for_surface ()
    }
  }

  private _remove_effect (actor: ExtensionsWindowActor) {
    const signals = this.windows.get (actor)
    if (!signals) return
    this.windows.delete (actor)
    signals.disconnect_all ()
    this.run ((m) => m.on_remove_effect (actor))
  }
}
