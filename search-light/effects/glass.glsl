uniform sampler2D tex;
uniform float w, h, r, value;
void main() {
  vec2 uv = cogl_tex_coord_in[0].st;
  vec2 size = vec2(w,h);
  vec2 corner = abs((uv - 0.5) * size) - (size * 0.5 - r);
  float d = length(max(corner, 0.0)) - r + 1.2;
  float coverage = 1.0 - smoothstep(-0.75, 0.75, d);
  cogl_color_out = texture2D(tex, uv) * coverage * vec4(value, value, value, 1.0);
}
