// SPDX-License-Identifier: GPL-2.0-or-later
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import { fragmentShader } from './fragment.js';

// Shell.BlurEffect paints a rectangle even on a rounded St.Widget. Apply the
// mask only to the background, never to text or icons above it.
const GlassMask = GObject.registerClass(
  class SearchLightGlassMask extends fragmentShader('Glass', 'glass.glsl') {
    resize(width, height, radius) {
      // GJS passes integral numbers as GLSL ints.
      this.set_uniform_value('w', width + 0.0001);
      this.set_uniform_value('h', height + 0.0001);
      this.set_uniform_value('r', radius + 0.0001);
    }
  },
);

const Backdrop = GObject.registerClass(
  class SearchLightBackdrop extends Clutter.Effect {
    // Copy only this monitor's popup rectangle on the GPU. A blur node
    // filters the copy before the outer shader applies the rounded outline.
    vfunc_paint_node(node) {
      const actor = this.get_actor();
      const view = actor.peek_stage_views()[0];
      if (!view || !this.radius) return;
      const scale = view.get_scale();
      const [x, y] = actor.get_transformed_position();
      const [w, h] = actor.get_transformed_size();
      const left = Math.round((x - view.layout.x) * scale);
      const top = Math.round((y - view.layout.y) * scale);
      const width = Math.round(w * scale);
      const height = Math.round(h * scale);
      const frame = view.get_framebuffer();
      if (left < 0 || top < 0 || width <= 0 || height <= 0 ||
          left + width > frame.get_width() || top + height > frame.get_height()) return;
      const blur = Clutter.BlurNode.new(width, height, this.radius * scale);
      const copy = Clutter.BlitNode.new(frame);
      copy.add_blit_rectangle(left, top, 0, 0, width, height);
      blur.add_child(copy);
      blur.add_rectangle(Clutter.ActorBox.new(0, 0, actor.width, actor.height));
      node.add_child(blur);
    }
  },
);

export class Glass {
  constructor(actor) {
    this.actor = actor;
    this.mask = new GlassMask();
    this.blur = new Backdrop();
    actor.add_effect(this.mask);
    actor.add_effect(this.blur);
  }

  update(width, height, radius, sigma, brightness, scale) {
    this.mask.resize(width, height, radius * scale);
    this.blur.radius = Math.round(sigma * scale);
    this.mask.set_uniform_value('value', brightness + 0.0001);
  }

  // Refresh the cached offscreen texture at a capped rate only while open.
  start() {
    if (this.timer) return;
    this.timer = GLib.timeout_add(GLib.PRIORITY_LOW, 80, () => {
      this.actor.queue_redraw();
      return GLib.SOURCE_CONTINUE;
    });
  }

  stop() {
    if (this.timer) GLib.Source.remove(this.timer);
    this.timer = 0;
  }

  destroy() {
    this.stop();
    this.actor.remove_effect(this.blur);
    this.actor.remove_effect(this.mask);
  }
}
