// imports.gi
import { fragmentEffect } from './fragment_hook.js'

// local modules
import { loadShader } from '../utils/io.js'

// ------------------------------------------------------------------- [imports]

const { declarations, code } = loadShader (
  import.meta.url,
  'shader/clip_shadow.frag'
)

export const ClipShadowEffect = fragmentEffect ('Shadow', declarations, code)
