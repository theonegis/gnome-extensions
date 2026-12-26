// imports.gi
import * as GObject from 'gi://GObject'
import * as Meta from 'gi://Meta'
import { fragmentEffect } from './fragment_hook.js'

// local modules
import { loadShader } from '../utils/io.js'
import * as types from '../utils/types.js'

// types
import { shell_version } from '../utils/ui.js'

// --------------------------------------------------------------- [end imports]

// Load fragment shader of rounded corners effect.
const { declarations, code } = loadShader (
  import.meta.url,
  'shader/rounded_corners.frag'
)

const Corners = fragmentEffect ('Corners', declarations, code)

export const RoundedCornersEffect = GObject.registerClass (
  {},
  class Effect extends Corners {
    /**
     * Used to update uniform variants of shader
     * @param corners_cfg   - Rounded corners settings of window
     * @param bounds_cfg - Outer bounds of rounded corners
     */
    update_uniforms (
      scale_factor: number,
      corners_cfg: types.RoundedCornersCfg,
      outer_bounds: types.Bounds,
      border: {
        width: number
        color: [number, number, number, number]
      } = { width: 0, color: [0, 0, 0, 0] },
      pixel_step?: [number, number]
    ) {
      const border_width = border.width * scale_factor
      const border_color = border.color

      const outer_radius = corners_cfg.border_radius * scale_factor
      const { padding, smoothing } = corners_cfg

      const bounds = [
        outer_bounds.x1 + padding.left * scale_factor,
        outer_bounds.y1 + padding.top * scale_factor,
        outer_bounds.x2 - padding.right * scale_factor,
        outer_bounds.y2 - padding.bottom * scale_factor,
      ]

      const inner_bounds = [
        bounds[0] + border_width,
        bounds[1] + border_width,
        bounds[2] - border_width,
        bounds[3] - border_width,
      ]

      let inner_radius = outer_radius - border_width
      if (inner_radius < 0.001) {
        inner_radius = 0.0
      }

      if (!pixel_step) {
        const actor = this.actor
        pixel_step = [1 / actor.get_width (), 1 / actor.get_height ()]

        // For wayland clients in Gnome 43.1, we can't get correct buffer size
        // from Meta.WindowActor to calculate pixel step, but its first child
        // offers correct one.
        if (
          shell_version () >= 43.1 &&
          actor instanceof Meta.WindowActor &&
          actor.first_child?.first_child
        ) {
          const { width, height } = actor.first_child.first_child
          pixel_step = [1 / (width * scale_factor), 1 / (height * scale_factor)]
        }
      }

      // Setup with squircle shape
      let exponent = smoothing * 10.0 + 2.0
      let radius = outer_radius * 0.5 * exponent
      const max_radius = Math.max (0, Math.min (bounds[2] - bounds[0], bounds[3] - bounds[1]))
      if (radius > max_radius) {
        exponent *= max_radius / radius
        radius = max_radius
      }
      inner_radius = outer_radius > 0 ? inner_radius * radius / outer_radius : 0

      this.setFloats ('bounds', bounds)
      this.setFloats ('inner_bounds', inner_bounds)
      this.setFloats ('pixel_step', pixel_step)
      this.setFloats ('border_width', [border_width])
      this.setFloats ('exponent', [exponent])
      this.setFloats ('clip_radius', [radius])
      this.setFloats ('border_color', border_color)
      this.setFloats ('inner_clip_radius', [inner_radius])
      this.queue_repaint ()
    }
  }
)
