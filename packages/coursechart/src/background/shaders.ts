export const vertexShader = /* glsl */ `
attribute vec2 a_position;
void main() { gl_Position = vec4(a_position, 0.0, 1.0); }
`

export const fragmentShader = /* glsl */ `
precision highp float;
uniform vec2 u_res;
uniform float u_time;
uniform vec2 u_cam;      // map point at the screen centre, in map pixels
uniform float u_zoom;
uniform vec2 u_pointer;  // -1..1
uniform float u_warp;    // 0..1
uniform float u_arrive;  // 0 while leaving a space, 1 while arriving in the next
uniform float u_travel;  // distance flown, only ever grows
uniform vec3 u_accent;
uniform float u_dpr;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
             mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = p * 2.03 + vec2(17.1, 9.2);
    a *= 0.5;
  }
  return v;
}

// One layer of stars. depth 0 is infinitely far, 1 moves with the map.
vec3 starLayer(vec2 p, vec2 dir, float depth, float cell, float density, float seed) {
  float scale = 1.0 + (u_zoom - 1.0) * depth;
  // Stars spread outward as the warp leaves, then arrive bunched up and spread out to rest,
  // so they move away from the centre the whole way.
  float spread = 1.0 + u_warp * u_warp * depth * 5.0;
  scale *= mix(spread, 1.0 / spread, u_arrive);
  vec2 q = (p + u_pointer * 40.0 * depth * u_dpr) / scale + u_cam * u_dpr * depth;
  vec2 g = q / (cell * u_dpr);
  vec2 id = floor(g);
  vec2 f = fract(g);
  float stretch = 1.0 + u_warp * u_warp * 70.0 * depth;
  vec3 col = vec3(0.0);
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 o = vec2(float(x), float(y));
      vec2 cid = id + o;
      float h = hash21(cid + seed);
      if (h > density) continue;
      vec2 star = o + vec2(hash21(cid + seed + 3.1), hash21(cid + seed + 7.7));
      vec2 d = (star - f) * cell * u_dpr * scale;
      float along = dot(d, dir);
      float perp = length(d - along * dir);
      float r = length(vec2(perp, along / stretch));
      float size = mix(0.5, 1.7, pow(hash21(cid + seed + 1.3), 4.0)) * u_dpr;
      float twinkle = 0.7 + 0.3 * sin(u_time * (0.6 + 2.5 * hash21(cid + 2.0)) + h * 40.0);
      float b = exp(-r * r / (size * size)) + 0.06 * size / (r + size);
      vec3 tint = mix(vec3(0.72, 0.82, 1.0), vec3(1.0, 0.86, 0.74), hash21(cid + seed + 5.5));
      tint = mix(tint, u_accent, 0.25 * hash21(cid + 9.0));
      col += tint * b * twinkle * mix(0.55, 1.2, depth);
    }
  }
  return col;
}

// Hyperspace: thin streaks flying out from the centre, one per angular lane. They follow
// u_travel, so they keep flying outward through the switch between spaces.
vec3 hyperspace(vec2 p) {
  float lanes = 260.0;
  float g = (atan(p.y, p.x) * 0.15915494 + 0.5) * lanes;
  float lane = floor(g);
  float h = hash21(vec2(lane, 7.3));
  float r = length(p) / length(u_res) * 2.0; // 0 at the centre, 1 at the corners
  float head = fract(hash21(vec2(lane, 1.9)) + u_travel * (0.35 + 0.65 * h));
  head *= head * 1.4; // perspective: streaks speed up as they near the edges
  float len = head * (0.2 + 0.5 * u_warp);
  float tail = clamp((r - head + len) / len, 0.0, 1.0) * step(r, head);
  float perp = (fract(g) - mix(0.25, 0.75, hash21(vec2(lane, 4.1)))) * 6.2831853 * length(p) / lanes;
  float width = mix(0.5, 1.3, h) * u_dpr * (0.6 + head);
  float b = tail * tail * exp(-perp * perp / (width * width)) * step(h, 0.6) * smoothstep(0.02, 0.15, r);
  return mix(vec3(0.75, 0.85, 1.0), u_accent, 0.5 * hash21(vec2(lane, 9.2))) * b * 1.6;
}

vec3 shootingStar(vec2 p) {
  float period = 6.5;
  float slot = floor(u_time / period);
  float t = fract(u_time / period) * period;
  if (hash21(vec2(slot, 4.2)) > 0.6 || t > 0.9) return vec3(0.0);
  vec2 start = (vec2(hash21(vec2(slot, 1.0)), hash21(vec2(slot, 2.0))) - 0.5) * u_res;
  float angle = mix(-2.6, -2.2, hash21(vec2(slot, 3.0)));
  vec2 dir = vec2(cos(angle), sin(angle));
  vec2 head = start + dir * t * 900.0 * u_dpr;
  float len = 220.0 * u_dpr;
  vec2 d = p - head;
  float along = clamp(dot(d, -dir), 0.0, len);
  float dist = length(d + dir * along);
  float fade = (1.0 - along / len) * smoothstep(0.0, 0.15, t) * smoothstep(0.9, 0.6, t);
  return mix(vec3(0.8, 0.9, 1.0), u_accent, 0.4) * exp(-dist * dist / (1.4 * u_dpr * u_dpr)) * fade * 1.4;
}

void main() {
  vec2 p = gl_FragCoord.xy - 0.5 * u_res;
  p.y = -p.y; // match screen coordinates, where y grows downwards
  vec2 dir = normalize(p + 0.0001);
  float vignette = 1.0 - smoothstep(0.35, 1.1, length(p / u_res));

  // Nebula: two noise fields drifting slowly, tinted by the space's accent.
  vec2 n = (p / u_dpr + u_cam * 0.04 + u_pointer * 8.0) * 0.0016;
  float cloud = fbm(n + vec2(u_time * 0.006, 0.0));
  float wisps = fbm(n * 2.3 - vec2(0.0, u_time * 0.01) + cloud * 1.6);
  vec3 nebula = mix(vec3(0.05, 0.04, 0.16), u_accent * 0.7, smoothstep(0.4, 0.85, wisps)) * smoothstep(0.3, 0.75, cloud);
  nebula += vec3(0.18, 0.06, 0.28) * smoothstep(0.55, 0.95, fbm(n * 1.3 + 40.0)) * 0.6;

  vec3 col = vec3(0.012, 0.015, 0.035) + nebula * 0.9;
  // The star layers jump between their leaving and arriving shapes at the switch, so they dim
  // there and the hyperspace streaks carry the motion.
  float stars = 1.0 - 0.9 * smoothstep(0.7, 1.0, u_warp);
  col += starLayer(p, dir, 0.06, 55.0, 0.32, 11.0) * stars;
  col += starLayer(p, dir, 0.18, 95.0, 0.28, 23.0) * stars;
  col += starLayer(p, dir, 0.42, 160.0, 0.22, 37.0) * stars;
  if (u_warp > 0.0) col += hyperspace(p) * smoothstep(0.15, 0.7, u_warp);
  col += shootingStar(p);

  // The jump between spaces: a bright core and a flash at the peak.
  col += u_accent * u_warp * u_warp * 0.35 * exp(-length(p / u_res) * 4.0);
  col += mix(vec3(0.6, 0.75, 1.0), u_accent, 0.5) * smoothstep(0.85, 1.0, u_warp) * 0.12;

  col *= mix(0.55, 1.0, vignette);
  col = 1.0 - exp(-col * 1.25);
  gl_FragColor = vec4(col, 1.0);
}
`
