import * as Clutter from 'gi://Clutter'
import * as Cogl from 'gi://Cogl'
import * as GObject from 'gi://GObject'
import * as Shell from 'gi://Shell'

// The bundled GI declarations predate Cogl.Snippet and Clutter's new API.
const cogl = Cogl as typeof Cogl & {
  SnippetHook: typeof Shell.SnippetHook
  Snippet: { new: (hook: Shell.SnippetHook, decl: string, post: string) => unknown }
}
const fragment = cogl.SnippetHook.FRAGMENT

// Register only the vfunc implemented by the current runtime. A separate type
// per shader is important because Clutter caches its snippet by GType.
interface FragmentEffect extends Clutter.OffscreenEffect {
  setFloats: (key: string, values: number[]) => void
}

export function fragmentEffect (name: string, declarations = '', code = ''): new () => FragmentEffect {
  const options = { GTypeName: 'Yilozt' + name }
  if (Shell.GLSLEffect) {
    return GObject.registerClass (
      options,
      class extends Shell.GLSLEffect {
        private readonly locations = new Map<string, number> ()

        vfunc_build_pipeline (): void {
          this.add_glsl_snippet (fragment, declarations, code, false)
        }

        setFloats (key: string, values: number[]): void {
          let location = this.locations.get (key)
          if (location === undefined) {
            location = this.get_uniform_location (key)
            this.locations.set (key, location)
          }
          this.set_uniform_float (location, values.length, values)
        }
      }
    )
  }

  // GNOME 51 uses names instead of integer uniform locations.
  return GObject.registerClass (
    options,
    class extends Clutter.ShaderEffect {
      vfunc_get_static_snippet () {
        return cogl.Snippet.new (fragment, declarations, code)
      }

      setFloats (key: string, values: number[]): void {
        const shader = this as typeof this & {
          set_uniform_float: (key: string, size: number, values: number[]) => void
        }
        shader.set_uniform_float (key, values.length, values)
      }
    }
  )
}
