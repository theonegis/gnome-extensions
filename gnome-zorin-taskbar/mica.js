// SPDX-License-Identifier: GPL-2.0-or-later
import Cairo from 'cairo'
import Gio from 'gi://Gio'
import GdkPixbuf from 'gi://GdkPixbuf'
import St from 'gi://St'
import * as Main from 'resource:///org/gnome/shell/ui/main.js'

// Decode only a thumbnail, off the shell thread. Never sample windows or
// capture the desktop. Reuse the thumbnail on resize and theme changes.
async function thumbnail(file, cancel) {
  const stream = await new Promise((resolve, reject) => {
    file.read_async(0, cancel, (source, result) => {
      try {
        resolve(source.read_finish(result))
      } catch (error) {
        reject(error)
      }
    })
  })
  try {
    return await new Promise((resolve, reject) => {
      GdkPixbuf.Pixbuf.new_from_stream_at_scale_async(
        stream, 128, 128, true, cancel, (_, result) => {
          try {
            resolve(GdkPixbuf.Pixbuf.new_from_stream_finish(result))
          } catch (error) {
            reject(error)
          }
        })
    })
  } finally {
    stream.close(null)
  }
}

// Project wallpaper coordinates through GNOME's centre crop and average
// over broad overlapping regions. A long, soft colour band keeps text clear.
function sample(image, monitor, geom, style) {
  const {width, height, rowstride, n_channels: channels} = image
  const pixels = image.get_pixels()
  const ratio = style === 'zoom'
    ? Math.max(monitor.width / width, monitor.height / height)
    : Math.min(monitor.width / width, monitor.height / height)
  const w = style === 'stretched' ? monitor.width : width * ratio
  const h = style === 'stretched' ? monitor.height : height * ratio
  const clamp = (v, max) => Math.max(0, Math.min(max - 1, Math.floor(v)))
  const {x, y, w: pw, h: ph, vertical} = geom
  // Look into the desktop from the panel edge. Never let clamping turn
  // half the sample area into copies of a single dark edge pixel.
  const cross = vertical ? x + pw / 2 - monitor.x : y + ph / 2 - monitor.y
  const extent = vertical ? monitor.width : monitor.height
  const inward = (cross < extent / 2 ? 1 : -1) * extent * 0.03
  const step = (vertical ? monitor.height : monitor.width) / 40
  return Array.from({length: 33}, (_, i) => {
    const along = vertical ? y - monitor.y + ph * i / 32 : x - monitor.x + pw * i / 32
    const rgb = [0, 0, 0]
    let total = 0
    for (let j = -4; j <= 4; j++) {
      const u = along + j * step
      if (u < 0 || u > step * 40) continue
      for (let k = 0; k < 8; k++) {
        const v = cross + k * inward
        const dx = ((vertical ? v : u) - monitor.width / 2) / w
        const dy = ((vertical ? u : v) - monitor.height / 2) / h
        const pos = clamp((0.5 + dy) * height, height) * rowstride +
          clamp((0.5 + dx) * width, width) * channels
        const weight = (5 - Math.abs(j)) * (9 - k)
        for (let c = 0; c < 3; c++) rgb[c] += pixels[pos + c] * weight
        total += weight
      }
    }
    return rgb.map(v => v / (total || 1))
  })
}

function luma([r, g, b]) {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

// Compress extreme brightness without washing out the local wallpaper hue.
function tintColor(color, theme, tint) {
  const gray = luma(color)
  const mixed = color.map((v, c) =>
    theme[c] * tint + (v + 0.25 * (v - gray)) * (1 - tint))
  const light = luma(mixed)
  const shift = luma(theme) >= 128
    ? Math.max(0, 165 - light) : Math.min(0, 85 - light)
  return mixed.map(v => Math.max(0, Math.min(255, v + shift)) / 255)
}

export class Mica {
  constructor(panel) {
    this.panel = panel
    this.area = new St.DrawingArea({
      name: 'taskbar-mica', reactive: false, x_expand: true, y_expand: true,
    })
    panel.insert_child_at_index(this.area, 0)
    this.area.connect('repaint', () => this.paint())
    this.bg = new Gio.Settings({schema_id: 'org.gnome.desktop.background'})
    this.ui = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'})
    const reload = () => this.load()
    this.bg.connectObject('changed', reload, this.area)
    this.ui.connectObject('changed::color-scheme', reload, this.area)
    // The Shell also notices file replacements at an unchanged URI.
    const manager = Main.layoutManager._bgManagers?.[panel.monitor.index]
    manager?.connectObject?.('changed', reload, this.area)
    this.load()
  }

  async load() {
    this.cancel?.cancel()
    const cancel = this.cancel = new Gio.Cancellable()
    const dark = this.ui.get_string('color-scheme') === 'prefer-dark'
    const uri = (dark && this.bg.get_string('picture-uri-dark')) ||
      this.bg.get_string('picture-uri')
    this.style = this.bg.get_string('picture-options')
    try {
      let image = null
      if (this.style !== 'none' && uri) {
        let file = Gio.File.new_for_commandline_arg(uri)
        if (uri.endsWith('.xml')) {
          const mgr = Main.layoutManager._bgManagers?.[this.panel.monitor.index]
          file = mgr?.backgroundActor?.content?.background?._animation?.keyFrameFiles?.[0]
        }
        if (file?.is_native()) image = await thumbnail(file, cancel)
      }
      if (cancel.is_cancelled()) return
      this.image = image
    } catch {
      // Keep a readable backdrop if a wallpaper is missing or unavailable.
      if (cancel.is_cancelled()) return
      this.image = null
    }
    this.palette = null
    this.area.queue_repaint()
  }

  update(theme, opacity) {
    const tint = 0.30 + 0.46 * opacity
    if (this.tint === tint && this.theme?.[0] === theme.red &&
        this.theme[1] === theme.green && this.theme[2] === theme.blue) return
    this.theme = [theme.red, theme.green, theme.blue]
    // The wallpaper is opaque. Opacity controls the strength of the theme
    // tint, with a contrast floor for bright or very dark photographs.
    this.tint = tint
    this.area.queue_repaint()
  }

  paint() {
    if (!this.theme) return
    const {geom, monitor} = this.panel
    const [width, height] = this.area.get_surface_size()
    if (!width || !height) return
    const gradient = new Cairo.LinearGradient(0, 0,
      geom.vertical ? 0 : width, geom.vertical ? height : 0)
    // Cache only the untinted wallpaper samples. Tint, panel radius and
    // surface size remain live; load() invalidates even for same-URI changes.
    const key = [monitor.x, monitor.y, monitor.width, monitor.height,
      geom.x, geom.y, geom.w, geom.h, geom.vertical, this.style].join('/')
    if (!this.palette || this.paletteKey !== key) {
      if (this.image) {
        this.palette = sample(this.image, monitor, geom, this.style)
      } else {
        const primary = this.bg.get_string('primary-color')
        const solid = [1, 3, 5].map(i => parseInt(primary.slice(i, i + 2), 16) || 0)
        this.palette = [solid, solid]
      }
      this.paletteKey = key
    }
    const colors = this.palette
    colors.forEach((color, i) => {
      const rgb = tintColor(color, this.theme, this.tint)
      gradient.addColorStopRGB(i / (colors.length - 1), ...rgb)
    })
    const cr = this.area.get_context()
    try {
      const radius = this.panel.get_theme_node().get_border_radius(St.Corner.TOPLEFT)
      const r = Math.min(radius, width / 2, height / 2)
      if (r > 0) {
        const q = Math.PI / 2
        cr.arc(width - r, r, r, -q, 0)
        cr.arc(width - r, height - r, r, 0, q)
        cr.arc(r, height - r, r, q, 2 * q)
        cr.arc(r, r, r, 2 * q, 3 * q)
        cr.closePath()
      } else {
        cr.rectangle(0, 0, width, height)
      }
      cr.setSource(gradient)
      cr.fill()
    } finally {
      cr.$dispose()
    }
  }

  destroy() {
    this.cancel.cancel()
    this.area.destroy()
    this.image = null
  }
}
