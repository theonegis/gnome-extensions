// SPDX-License-Identifier: GPL-2.0-or-later
import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';

// Keep one GLSL source for both APIs. GNOME 51 caches a static snippet
// per GType, so each shader needs a separate registered class.
export function fragmentShader(name, filename) {
  const options = { GTypeName: 'SearchLight' + name + 'Fragment' };
  let source;
  function readSource() {
    if (!source) {
      const file = Gio.File.new_for_uri(import.meta.url).get_parent().get_child(filename);
      source = new TextDecoder().decode(file.load_contents(null)[1]);
    }
    return source;
  }

  if (Clutter.ShaderEffect.prototype.set_shader_source) {
    return GObject.registerClass(options, class extends Clutter.ShaderEffect {
      _init(params = {}) {
        super._init({ shader_type: Clutter.ShaderType.FRAGMENT_SHADER, ...params });
        this.set_shader_source(readSource());
        this.set_uniform_value('tex', 0);
      }
    });
  }

  return GObject.registerClass(options, class extends Clutter.ShaderEffect {
    vfunc_get_static_snippet() {
      // Cogl generates main() and binds layer zero to texture unit zero.
      const match = readSource().match(/^([\s\S]*?)void\s+main\s*\(\s*\)\s*\{([\s\S]*)\}\s*$/);
      if (!match) throw new Error('Invalid fragment shader ' + filename);
      return Cogl.Snippet.new(Cogl.SnippetHook.FRAGMENT, match[1], match[2]);
    }
  });
}
