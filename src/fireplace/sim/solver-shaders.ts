import { VALUE_NOISE } from "../glsl/noise";

/**
 * Stable-fluids fire on a vertical slice of the firebox, in meters and seconds.
 * Velocity: RG, m/s. Scalars: R temperature (1 ≈ 1600 K above ambient),
 * G smoke, B unburnt wood gas, A burn rate.
 * Sides and obstacles are walls. The top above the flue and the bottom edge
 * are open, so fresh air enters low and smoke leaves through the throat.
 */
const COMMON = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D uMask;
uniform vec2 uTexel;
uniform vec2 uDomain;
uniform float uCellSize;

bool isWall(vec2 uv) {
  if (uv.x < 0.0 || uv.x > 1.0) return true;
  if (uv.y < 0.0 || uv.y > 1.0) return false;
  return texture2D(uMask, uv).r > 0.5;
}
bool isOpen(vec2 uv) { return uv.y < 0.0 || uv.y > 1.0; }
vec2 metersAt(vec2 uv) { return vec2((uv.x - 0.5) * uDomain.x, uv.y * uDomain.y); }
${VALUE_NOISE}
`;

export const ADVECT_VELOCITY = /* glsl */ `${COMMON}
uniform sampler2D uVelocity;
uniform float uDt;
uniform float uDamping;
void main() {
  if (isWall(vUv)) { gl_FragColor = vec4(0.0); return; }
  vec2 v = texture2D(uVelocity, vUv).xy;
  vec2 mid = vUv - 0.5 * uDt * v / uDomain;
  vec2 back = vUv - uDt * texture2D(uVelocity, mid).xy / uDomain;
  gl_FragColor = vec4(texture2D(uVelocity, back).xy * exp(-uDamping * uDt), 0.0, 1.0);
}
`;

export const MEASURE_CURL = /* glsl */ `${COMMON}
uniform sampler2D uVelocity;
vec2 velocityAt(vec2 uv) { return isWall(uv) ? vec2(0.0) : texture2D(uVelocity, uv).xy; }
void main() {
  vec2 left = velocityAt(vUv - vec2(uTexel.x, 0.0));
  vec2 right = velocityAt(vUv + vec2(uTexel.x, 0.0));
  vec2 below = velocityAt(vUv - vec2(0.0, uTexel.y));
  vec2 above = velocityAt(vUv + vec2(0.0, uTexel.y));
  float curl = ((right.y - left.y) - (above.x - below.x)) / (2.0 * uCellSize);
  gl_FragColor = vec4(curl, 0.0, 0.0, 1.0);
}
`;

export const APPLY_FORCES = /* glsl */ `${COMMON}
uniform sampler2D uVelocity;
uniform sampler2D uScalars;
uniform sampler2D uCurl;
uniform float uDt;
uniform float uTime;
uniform float uBuoyancy;
uniform float uSmokeWeight;
uniform float uVorticity;
uniform float uTurbulence;
uniform float uDraft;
uniform float uSideDrag;
float spinAt(vec2 uv) { return texture2D(uCurl, uv).x; }
void main() {
  if (isWall(vUv)) { gl_FragColor = vec4(0.0); return; }
  vec2 v = texture2D(uVelocity, vUv).xy;
  vec4 s = texture2D(uScalars, vUv);
  float spin = spinAt(vUv);
  vec2 gradient = vec2(
    abs(spinAt(vUv + vec2(uTexel.x, 0.0))) - abs(spinAt(vUv - vec2(uTexel.x, 0.0))),
    abs(spinAt(vUv + vec2(0.0, uTexel.y))) - abs(spinAt(vUv - vec2(0.0, uTexel.y))));
  vec2 towardSpin = gradient / (length(gradient) + 1e-5);
  vec2 confinement = uVorticity * uCellSize * vec2(towardSpin.y, -towardSpin.x) * spin;
  vec2 p = metersAt(vUv);
  float lift = uBuoyancy * s.r - uSmokeWeight * s.g;
  float gust = valueNoise(p * vec2(11.0, 6.0) + vec2(uTime * 0.8, -uTime * 2.6)) - 0.5;
  vec2 turbulence = uTurbulence * vec2(gust, 0.25 * gust) * min(s.r, 1.5);
  // The chimney pulls up through the whole firebox but only gathers the flow sideways near the throat.
  vec2 draft = uDraft * vec2(-p.x * 1.2 * smoothstep(0.72, 1.0, vUv.y), smoothstep(0.45, 0.95, vUv.y));
  // In 3D, air also feeds the flames from the front and back. A 2D slice can only pull it in
  // from the sides, which drags the flames inward; damp that sideways inflow low in the firebox.
  vec2 sideDrag = vec2(-uSideDrag * v.x * (1.0 - smoothstep(0.75, 1.0, vUv.y)), 0.0);
  v += uDt * (vec2(0.0, lift) + confinement + turbulence + draft + sideDrag);
  gl_FragColor = vec4(v, 0.0, 1.0);
}
`;

export const ADVECT_AND_BURN = /* glsl */ `${COMMON}
uniform sampler2D uScalars;
uniform sampler2D uVelocity;
uniform float uDt;
uniform float uTime;
uniform float uFuelRate;
uniform float uBurnRate;
uniform float uHeatRelease;
uniform float uSootYield;
uniform float uCooling;
uniform float uRadiative;
uniform float uSmokeFade;
uniform vec4 uLogEnds[LOG_COUNT];    // start.xy, end.xy in solver meters
uniform vec4 uLogParams[LOG_COUNT];  // radius, gas release, seed, surface glow

// Catmull-Rom sampling, clamped to the four nearest texels so it never overshoots.
vec4 sampleScalarsSharp(vec2 uv) {
  vec2 grid = uv / uTexel - 0.5;
  vec2 i = floor(grid), f = grid - i;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
  vec2 w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f));
  vec2 w3 = f * f * (-0.5 + 0.5 * f);
  float wx[4]; wx[0] = w0.x; wx[1] = w1.x; wx[2] = w2.x; wx[3] = w3.x;
  float wy[4]; wy[0] = w0.y; wy[1] = w1.y; wy[2] = w2.y; wy[3] = w3.y;
  vec4 sum = vec4(0.0), low = vec4(1e5), high = vec4(-1e5);
  for (int y = 0; y < 4; y++) {
    for (int x = 0; x < 4; x++) {
      vec4 value = texture2D(uScalars, (i + vec2(float(x) - 0.5, float(y) - 0.5)) * uTexel);
      sum += value * wx[x] * wy[y];
      if ((x == 1 || x == 2) && (y == 1 || y == 2)) { low = min(low, value); high = max(high, value); }
    }
  }
  return clamp(sum, low, high);
}

void main() {
  if (isWall(vUv)) { gl_FragColor = vec4(0.0); return; }
  vec2 v = texture2D(uVelocity, vUv).xy;
  vec2 back = vUv - uDt * v / uDomain;
  vec4 s = back.y < 0.0 ? vec4(0.0) : sampleScalarsSharp(back);
  vec2 p = metersAt(vUv);

  float gasIn = 0.0;
  float surfaceHeat = 0.0;
  for (int i = 0; i < LOG_COUNT; i++) {
    vec4 ends = uLogEnds[i];
    vec4 logParams = uLogParams[i];
    vec2 a = ends.xy, axis = ends.zw - ends.xy;
    float len = length(axis);
    float t = clamp(dot(p - a, axis) / dot(axis, axis), 0.0, 1.0);
    vec2 offset = p - a - axis * t;
    float reach = length(offset);
    float gap = reach - logParams.x;
    float shell = 1.0 - smoothstep(0.0, 0.022, gap);
    // Wood gas only escapes from the top of each log, where it is hottest.
    float facing = smoothstep(0.45, 0.95, offset.y / max(reach, 1e-4));
    float along = t * len;
    // Burning spots stay put for tens of seconds and only drift; their output flickers gently.
    float anchor = smoothstep(0.38, 0.6, valueNoise(vec2(along * 20.0 + logParams.z * 13.0, uTime * 0.02 + logParams.z)));
    float flicker = 0.7 + 0.3 * valueNoise(vec2(along * 22.0 - logParams.z, uTime * 2.2 - logParams.z));
    float tongues = anchor * flicker;
    float endFade = smoothstep(0.0, 0.07, along) * smoothstep(0.0, 0.07, len - along);
    // Gas released right under another log pools in the gap; most of it escapes elsewhere.
    float covered = 0.0;
    for (int j = 0; j < LOG_COUNT; j++) {
      if (j == i) continue;
      vec4 other = uLogEnds[j];
      float span = step(min(other.x, other.z), p.x) * step(p.x, max(other.x, other.z));
      float otherY = mix(other.y, other.w, clamp((p.x - other.x) / (other.z - other.x), 0.0, 1.0));
      float above = otherY - p.y;
      covered = max(covered, span * step(0.0, above) * (1.0 - smoothstep(0.1, 0.2, above)));
    }
    // The pile burns hottest in the middle, where the logs heat each other; the ends smoulder.
    float pileCenter = mix(0.15, 1.0, 1.0 - smoothstep(0.06, 0.24, abs(p.x)));
    gasIn += shell * facing * tongues * endFade * logParams.y * (1.0 - 0.92 * covered) * pileCenter;
    surfaceHeat = max(surfaceHeat, shell * logParams.w * endFade * facing * (0.35 + 0.65 * anchor) * (1.0 - 0.7 * covered) * mix(0.5, 1.0, pileCenter));
  }

  // Pyrolysis gas leaves the wood hot, so it lights at once instead of pooling unburnt.
  float released = gasIn * uFuelRate * uDt;
  float temperature = max(s.r, surfaceHeat) + released * 1.2;
  float smoke = s.g;
  float fuel = s.b + released;
  float ignition = smoothstep(0.12, 0.32, temperature);
  float burned = fuel * (1.0 - exp(-uBurnRate * ignition * uDt));
  fuel -= burned;
  temperature += burned * uHeatRelease;
  smoke += burned * uSootYield;
  float t2 = temperature * temperature;
  temperature = max(0.0, temperature - uDt * (uRadiative * t2 * t2 + uCooling * temperature));
  smoke *= exp(-uSmokeFade * uDt);
  fuel *= exp(-0.35 * uDt);
  gl_FragColor = vec4(temperature, smoke, fuel, burned / max(uDt, 1e-4));
}
`;

export const MEASURE_DIVERGENCE = /* glsl */ `${COMMON}
uniform sampler2D uVelocity;
uniform float uFrontBackFeed;
vec2 velocityAt(vec2 uv, vec2 center) {
  if (isWall(uv)) return vec2(0.0);
  if (isOpen(uv)) return center;
  return texture2D(uVelocity, uv).xy;
}
void main() {
  if (isWall(vUv)) { gl_FragColor = vec4(0.0); return; }
  vec2 center = texture2D(uVelocity, vUv).xy;
  vec2 left = velocityAt(vUv - vec2(uTexel.x, 0.0), center);
  vec2 right = velocityAt(vUv + vec2(uTexel.x, 0.0), center);
  vec2 below = velocityAt(vUv - vec2(0.0, uTexel.y), center);
  vec2 above = velocityAt(vUv + vec2(0.0, uTexel.y), center);
  float stretch = above.y - below.y;
  // A rising column needs air. In a 2D slice it can only come from the sides, which bends every
  // flame toward the hottest plume. In a real firebox most of it comes from the front and back:
  // let that out-of-plane air feed upward stretching below the throat.
  float feed = uFrontBackFeed * max(stretch, 0.0) * (1.0 - smoothstep(0.6, 0.9, vUv.y));
  gl_FragColor = vec4(((right.x - left.x) + stretch - feed) / (2.0 * uCellSize), 0.0, 0.0, 1.0);
}
`;

export const RELAX_PRESSURE = /* glsl */ `${COMMON}
uniform sampler2D uPressure;
uniform sampler2D uDivergence;
float pressureAt(vec2 uv, float center) {
  if (isOpen(uv)) return 0.0;
  if (isWall(uv)) return center;
  return texture2D(uPressure, uv).x;
}
void main() {
  if (isWall(vUv)) { gl_FragColor = vec4(0.0); return; }
  float center = texture2D(uPressure, vUv).x;
  float sum = pressureAt(vUv - vec2(uTexel.x, 0.0), center) + pressureAt(vUv + vec2(uTexel.x, 0.0), center)
            + pressureAt(vUv - vec2(0.0, uTexel.y), center) + pressureAt(vUv + vec2(0.0, uTexel.y), center);
  float divergence = texture2D(uDivergence, vUv).x;
  gl_FragColor = vec4((sum - uCellSize * uCellSize * divergence) * 0.25, 0.0, 0.0, 1.0);
}
`;

export const SUBTRACT_PRESSURE_GRADIENT = /* glsl */ `${COMMON}
uniform sampler2D uVelocity;
uniform sampler2D uPressure;
float pressureAt(vec2 uv, float center) {
  if (isOpen(uv)) return 0.0;
  if (isWall(uv)) return center;
  return texture2D(uPressure, uv).x;
}
void main() {
  if (isWall(vUv)) { gl_FragColor = vec4(0.0); return; }
  float center = texture2D(uPressure, vUv).x;
  vec2 gradient = vec2(
    pressureAt(vUv + vec2(uTexel.x, 0.0), center) - pressureAt(vUv - vec2(uTexel.x, 0.0), center),
    pressureAt(vUv + vec2(0.0, uTexel.y), center) - pressureAt(vUv - vec2(0.0, uTexel.y), center)) / (2.0 * uCellSize);
  gl_FragColor = vec4(texture2D(uVelocity, vUv).xy - gradient, 0.0, 1.0);
}
`;

export const CLEAR_FIELD = /* glsl */ `
precision highp float;
void main() { gl_FragColor = vec4(0.0); }
`;
