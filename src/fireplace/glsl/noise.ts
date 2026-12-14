/** Value noise for world-space effects (solver forcing, flame detail, soot). */
export const VALUE_NOISE = /* glsl */ `
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float valueNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), f.x),
             mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  return 0.5 * valueNoise(p) + 0.25 * valueNoise(p * 2.03 + 7.1)
       + 0.125 * valueNoise(p * 4.07 + 12.7) + 0.0625 * valueNoise(p * 8.11 + 3.3);
}
`;

/**
 * Noise that tiles over a bake domain. Every frequency is rounded so a whole
 * number of cells fits the domain, then cell ids wrap.
 */
export const TILED_NOISE = /* glsl */ `
uniform vec2 uDomain;
float hash21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec2 hash22(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453);
}
vec2 periodFor(float frequency) { return max(vec2(1.0), floor(frequency * uDomain + 0.5)); }
float hashTiledCell(vec2 cell, vec2 period) { return hash21(mod(cell, period)); }
float tiledNoise(vec2 face, float frequency) {
  vec2 period = periodFor(frequency);
  vec2 p = face / uDomain * period;
  vec2 c = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hashTiledCell(c, period), hashTiledCell(c + vec2(1.0, 0.0), period), f.x),
             mix(hashTiledCell(c + vec2(0.0, 1.0), period), hashTiledCell(c + vec2(1.0, 1.0), period), f.x), f.y);
}
float tiledFbm(vec2 face, float frequency) {
  return 0.52 * tiledNoise(face, frequency) + 0.28 * tiledNoise(face + 7.1, frequency * 2.0)
       + 0.14 * tiledNoise(face + 12.7, frequency * 4.0) + 0.06 * tiledNoise(face + 3.3, frequency * 8.0);
}
vec2 tiledCell(vec2 face, float frequency) {
  vec2 period = periodFor(frequency);
  return mod(floor(face / uDomain * period), period);
}
vec2 tiledFract(vec2 face, float frequency) {
  vec2 period = periodFor(frequency);
  return fract(face / uDomain * period);
}
// x: distance to nearest site, y: distance to second site, z: nearest cell hash.
vec3 tiledVoronoi(vec2 face, vec2 cellsPerDomain) {
  vec2 p = face / uDomain * cellsPerDomain;
  vec2 i = floor(p), f = fract(p);
  float nearest = 8.0, second = 8.0, id = 0.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y));
      vec2 cell = mod(i + g, cellsPerDomain);
      vec2 r = g + hash22(cell) - f;
      float d = dot(r, r);
      if (d < nearest) { second = nearest; nearest = d; id = hash21(cell); }
      else if (d < second) { second = d; }
    }
  }
  return vec3(sqrt(nearest), sqrt(second), id);
}
`;
