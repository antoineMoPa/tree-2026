/**
 * The view through a lit village window, baked once: a warm room with a little decorated tree,
 * a lamp, drawn curtains at the sides and frost in the lower corners. u runs across the pane, v up it
 * (pane ≈ 1 x 1.4). It multiplies the pane's emissive color, so the house flicker still drives it.
 */
export const WINDOW_ROOM_SHADER = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform int uOutput;
uniform vec2 uTexel;

float hashRoom(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noiseRoom(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hashRoom(i), hashRoom(i + vec2(1.0, 0.0)), f.x), mix(hashRoom(i + vec2(0.0, 1.0)), hashRoom(i + vec2(1.0, 1.0)), f.x), f.y);
}

void main() {
  vec2 uv = vUv;
  // Back wall: striped wallpaper, brighter around the lamp; floor boards below.
  vec3 wall = mix(vec3(0.85, 0.55, 0.32), vec3(0.75, 0.46, 0.26), step(0.5, fract(uv.x * 9.0)));
  vec3 color = wall;
  float floorLine = 0.24;
  if (uv.y < floorLine) {
    float board = step(0.92, fract(uv.x * 7.0 + floor(uv.y * 20.0) * 0.37));
    color = vec3(0.45, 0.25, 0.12) * (0.85 + 0.2 * noiseRoom(uv * vec2(4.0, 60.0))) * (1.0 - 0.4 * board);
  }
  // Baseboard.
  color = mix(color, vec3(0.9, 0.8, 0.65), step(floorLine, uv.y) * step(uv.y, floorLine + 0.025));
  // Lamp glow at upper left.
  float lamp = exp(-12.0 * dot(uv - vec2(0.3, 0.72), (uv - vec2(0.3, 0.72)) * vec2(1.0, 2.0)));
  color *= 0.55 + 0.9 * lamp;
  color += vec3(1.0, 0.8, 0.5) * smoothstep(0.06, 0.0, length((uv - vec2(0.3, 0.74)) * vec2(1.0, 1.4))) * 1.2;
  // A small tree, right of center, with colored lights.
  vec2 t = uv - vec2(0.64, 0.2);
  float tierY = t.y / 0.5;
  float halfWidth = 0.17 * (1.0 - tierY) * (0.85 + 0.15 * fract(tierY * 3.0));
  float tree = step(0.0, tierY) * step(tierY, 1.0) * step(abs(t.x), halfWidth);
  float trunk = step(abs(t.x), 0.025) * step(-0.05, t.y) * step(t.y, 0.0);
  color = mix(color, vec3(0.35, 0.2, 0.1) * 0.5, trunk);
  color = mix(color, vec3(0.08, 0.24, 0.12) * (0.7 + 0.5 * noiseRoom(uv * 40.0)), tree);
  vec2 lightCell = floor(uv * vec2(22.0, 30.0));
  float bulb = tree * step(0.86, hashRoom(lightCell)) * smoothstep(0.35, 0.1, length(fract(uv * vec2(22.0, 30.0)) - 0.5));
  vec3 bulbColor = hashRoom(lightCell + 3.0) < 0.33 ? vec3(1.6, 0.25, 0.2) : hashRoom(lightCell + 3.0) < 0.66 ? vec3(1.6, 1.2, 0.4) : vec3(0.3, 0.6, 1.6);
  color = mix(color, bulbColor, bulb);
  color = mix(color, vec3(1.8, 1.5, 0.6), smoothstep(0.03, 0.0, length((uv - vec2(0.64, 0.71)) * vec2(1.0, 1.4))));
  // Curtains, gathered toward the sides, with folds.
  float side = min(uv.x, 1.0 - uv.x);
  float curtainEdge = 0.14 + 0.05 * uv.y;
  float curtain = smoothstep(curtainEdge + 0.01, curtainEdge - 0.01, side);
  float folds = 0.75 + 0.25 * sin(uv.x * 90.0 + sin(uv.y * 6.0));
  color = mix(color, vec3(0.6, 0.08, 0.07) * folds * (0.6 + 0.6 * lamp), curtain);
  // Frost creeping in from the lower corners.
  vec2 corner = vec2(min(uv.x, 1.0 - uv.x), uv.y);
  float frost = smoothstep(0.32, 0.12, length(corner * vec2(1.0, 1.4)) + 0.12 * (noiseRoom(uv * 18.0) - 0.5));
  color = mix(color, vec3(0.75, 0.82, 0.9), 0.7 * frost);
  gl_FragColor = vec4(clamp(color * 0.8, 0.0, 1.0), 1.0);
}
`;
