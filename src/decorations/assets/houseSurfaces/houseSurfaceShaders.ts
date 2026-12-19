// Bake shaders for the village houses' surfaces. Each renders one tile of a procedural material
// (plaster, clapboard, brick, shingles, painted wood, louvers, fieldstone, cliff rock, snow) into albedo,
// normal and AO/roughness maps that repeat seamlessly. Faces map 1 tile = `domain` cm.
import { TILED_NOISE } from '../../../fireplace/glsl/noise';

export const HOUSE_SURFACE_KINDS = ['plaster', 'clapboard', 'brick', 'shingle', 'paintedWood', 'louver', 'stone', 'snow', 'planks', 'cliff'] as const;
export type HouseSurfaceKind = (typeof HOUSE_SURFACE_KINDS)[number];

/** Tile size in cm. Repeating features (boards, bricks, shingles, slats) fit a whole number of times. */
export function measureSurfaceDomainCm(kind: HouseSurfaceKind, brickCm = 0.45): readonly [number, number] {
  switch (kind) {
    case 'clapboard': return [3.2, 3.2];
    case 'brick': return [8 * brickCm, 20 * brickCm * (0.22 / 0.52)];
    case 'shingle': return [8 * 0.42, 10 * 0.36];
    case 'louver': return [4, 36 * 0.11];
    case 'planks': return [12 * 0.28, 4];
    // Trim and walls are what the zoom flies past closest: a smaller tile packs more texels per cm.
    case 'plaster': case 'paintedWood': return [3, 3];
    default: return [6, 6];
  }
}

const PRELUDE = /* glsl */`
precision highp float;
varying vec2 vUv;
uniform int uOutput;
uniform vec2 uTexel;
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform float uSeed;
${TILED_NOISE}

/** Value noise stretched per axis (wood grain), still tiling over the domain. */
float tiledNoiseAniso(vec2 face, vec2 frequency) {
  vec2 period = max(vec2(1.0), floor(frequency * uDomain + 0.5));
  vec2 p = face / uDomain * period;
  vec2 c = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hashTiledCell(c, period), hashTiledCell(c + vec2(1.0, 0.0), period), f.x),
             mix(hashTiledCell(c + vec2(0.0, 1.0), period), hashTiledCell(c + vec2(1.0, 1.0), period), f.x), f.y);
}
float tiledFbmAniso(vec2 face, vec2 frequency) {
  return 0.55 * tiledNoiseAniso(face, frequency) + 0.3 * tiledNoiseAniso(face + 5.3, frequency * 2.0)
       + 0.15 * tiledNoiseAniso(face + 1.7, frequency * 4.0);
}

struct Surface { float height; vec3 albedo; float roughness; float ao; };
`;

const PLASTER = /* glsl */`
Surface measureSurface(vec2 face) {
  float patches = tiledFbm(face + uSeed, 0.5);
  float stucco = tiledFbm(face + 3.1, 9.0);
  float trowel = smoothstep(0.55, 0.7, tiledNoise(face + 0.5 * vec2(patches), 4.0));
  float streak = smoothstep(0.55, 0.85, tiledFbmAniso(face + uSeed, vec2(4.0, 0.34)));
  Surface s;
  s.height = 0.014 * stucco + 0.006 * trowel;
  s.albedo = uColorA * (0.95 + 0.1 * patches + 0.07 * (stucco - 0.5) + 0.02 * trowel) * (1.0 - 0.04 * streak);
  s.roughness = 0.94;
  s.ao = 0.82 + 0.18 * stucco;
  return s;
}
`;

const CLAPBOARD = /* glsl */`
Surface measureSurface(vec2 face) {
  float boardH = 0.32;
  float row = floor(face.y / boardH), f = fract(face.y / boardH);
  float grain = tiledFbmAniso(face + row * 7.3, vec2(1.2, 30.0));
  float peel = smoothstep(0.74, 0.78, tiledFbmAniso(face + 9.0 + uSeed, vec2(1.5, 4.0)));
  Surface s;
  // Each board is thickest at its lower lip, which shades a thin line just under it.
  s.height = 0.04 * (1.0 - f) + 0.006 * grain - 0.006 * peel;
  float lip = smoothstep(0.0, 0.1, f);
  vec3 paint = uColorA * (0.95 + 0.08 * hashTiledCell(vec2(row, uSeed), vec2(10.0, 1e4)) + 0.05 * (grain - 0.5));
  s.albedo = mix(paint, vec3(0.36, 0.27, 0.19) * (0.8 + 0.4 * grain), 0.7 * peel) * mix(0.62, 1.0, lip);
  s.roughness = mix(0.68, 0.9, peel);
  s.ao = mix(0.55, 1.0, lip);
  return s;
}
`;

/** Running bond in study units (brick 0.52 x 0.22, joint 0.03), after the brick material study. */
const BRICK = /* glsl */`
Surface measureSurface(vec2 face) {
  vec2 cellsPerDomain = vec2(8.0, 20.0);
  vec2 brickSize = uDomain / cellsPerDomain;
  float row = floor(face.y / brickSize.y);
  vec2 tile = vec2(face.x / brickSize.x + 0.5 * mod(row, 2.0), face.y / brickSize.y);
  vec2 cell = mod(floor(tile), cellsPerDomain);
  vec2 bond = vec2(0.52, 0.22);
  vec2 edge = min(fract(tile), 1.0 - fract(tile)) * bond;
  float signedEdge = min(edge.x, edge.y) - 0.015 + (tiledNoise(face, 60.0) - 0.5) * 0.008;
  float clay = smoothstep(-0.0015, 0.0035, signedEdge);
  float sand = tiledNoise(face + 2.0, 110.0) - 0.5;
  float batch = hashTiledCell(cell + uSeed, vec2(1e4));
  float cloud = tiledFbm(face + cell * 0.31, 6.0) - 0.5;
  vec3 clayColor = uColorA * (1.0 + 0.32 * (batch - 0.5) + 0.25 * cloud) * (1.0 + 0.22 * sand);
  float chalk = smoothstep(0.35, 0.75, tiledNoise(face + 11.0, 25.0)) * (1.0 - smoothstep(0.0, 0.09, signedEdge));
  clayColor = mix(clayColor, vec3(0.78, 0.75, 0.69), 0.22 * chalk);
  vec3 mortarColor = uColorB * (0.9 + 0.18 * (tiledNoise(face, 45.0) - 0.5));
  float mortarHeight = 0.08 + 0.055 * tiledNoise(face + 4.0, 40.0);
  float clayHeight = 0.73 + 0.27 * smoothstep(0.0, 0.015, signedEdge) + 0.04 * sand;
  Surface s;
  float h = mix(mortarHeight, clayHeight, clay);
  s.height = h * 0.09 * brickSize.x;
  float contact = mix(0.72, 1.0, smoothstep(0.06, 0.85, h));
  s.albedo = mix(mortarColor, clayColor, clay) * contact;
  s.roughness = mix(0.97, 0.86 + 0.1 * abs(sand), clay);
  s.ao = contact;
  return s;
}
`;

const SHINGLE = /* glsl */`
Surface measureSurface(vec2 face) {
  vec2 cellsPerDomain = vec2(8.0, 10.0);
  vec2 size = uDomain / cellsPerDomain;
  float row = floor(face.y / size.y);
  float rowId = mod(row, cellsPerDomain.y);
  float x = face.x / size.x + 0.5 * mod(row, 2.0) + 0.2 * hashTiledCell(vec2(rowId, 3.0), vec2(1e4));
  float tile = mod(floor(x), cellsPerDomain.x), fx = fract(x);
  float id = hashTiledCell(vec2(tile, rowId) + uSeed, vec2(1e4));
  // Butts are not quite straight: each tile ends a little higher or lower.
  float f = clamp(fract(face.y / size.y) - 0.1 * (id - 0.5), 0.0, 1.0);
  float gap = (1.0 - smoothstep(0.0, 0.05, min(fx, 1.0 - fx))) * step(0.08, f);
  float grain = tiledFbmAniso(face + id * 13.0, vec2(28.0, 2.0));
  float moss = smoothstep(0.62, 0.8, tiledFbm(face + uSeed * 3.0, 0.9));
  float shade = mix(0.5, 1.0, smoothstep(0.0, 0.12, f));
  Surface s;
  s.height = 0.055 * (1.0 - f) - 0.025 * gap + 0.005 * grain;
  vec3 color = uColorA * (0.78 + 0.38 * id) * (0.94 + 0.1 * grain);
  color = mix(color, color * vec3(0.8, 0.95, 0.7), 0.45 * moss);
  s.albedo = color * shade * (1.0 - 0.4 * gap);
  s.roughness = 0.78 + 0.15 * id;
  s.ao = shade * (1.0 - 0.3 * gap);
  return s;
}
`;

const PAINTED_WOOD_FIELD = /* glsl */`
Surface measurePaintedWood(vec2 face) {
  float grain = tiledFbmAniso(face + uSeed, vec2(1.4, 26.0));
  float brush = tiledNoiseAniso(face, vec2(0.8, 60.0));
  float chip = smoothstep(0.79, 0.81, tiledFbm(face + 17.0 + uSeed, 9.0));
  Surface s;
  vec3 bare = vec3(0.55, 0.47, 0.38) * (0.8 + 0.4 * grain);
  s.albedo = mix(uColorA * (0.94 + 0.08 * grain + 0.04 * brush), bare, 0.6 * chip);
  s.roughness = mix(0.5, 0.88, chip);
  s.height = 0.006 * grain + 0.003 * brush - 0.012 * chip;
  s.ao = 1.0 - 0.25 * chip;
  return s;
}
`;

const PAINTED_WOOD = /* glsl */`
${PAINTED_WOOD_FIELD}
Surface measureSurface(vec2 face) { return measurePaintedWood(face); }
`;

const LOUVER = /* glsl */`
${PAINTED_WOOD_FIELD}
Surface measureSurface(vec2 face) {
  Surface s = measurePaintedWood(face);
  float f = fract(face.y / (uDomain.y / 36.0));
  float shade = mix(0.42, 1.0, smoothstep(0.0, 0.2, f));
  s.height += 0.03 * f;
  s.albedo *= shade;
  s.ao = shade;
  return s;
}
`;

const STONE = /* glsl */`
Surface measureSurface(vec2 face) {
  vec2 warp = 0.12 * vec2(tiledFbm(face, 2.0), tiledFbm(face + 4.0, 2.0));
  vec3 v = tiledVoronoi(face + warp, vec2(9.0, 13.0));
  float edge = v.y - v.x;
  float stone = smoothstep(0.03, 0.14, edge);
  float pits = tiledFbm(face + v.z * 9.0, 7.0);
  vec3 rock = uColorA * (0.68 + 0.64 * v.z) * vec3(1.0 + 0.1 * (v.z - 0.5), 1.0, 1.0 - 0.1 * (v.z - 0.5));
  Surface s;
  s.height = 0.08 * smoothstep(0.02, 0.35, edge) + 0.015 * pits;
  s.albedo = mix(uColorB * (0.85 + 0.3 * pits), rock * (0.85 + 0.3 * pits), stone);
  s.roughness = mix(0.97, 0.84, stone);
  s.ao = mix(0.5, 1.0, smoothstep(0.0, 0.2, edge));
  return s;
}
`;

const SNOW = /* glsl */`
Surface measureSurface(vec2 face) {
  float drift = tiledFbm(face + uSeed, 0.9);
  float crust = tiledFbm(face + 4.0, 12.0);
  float sparkle = step(0.985, hashTiledCell(floor(face / uDomain * 160.0), vec2(160.0)));
  Surface s;
  s.height = 0.05 * drift + 0.012 * crust;
  vec3 color = uColorA * mix(vec3(0.9, 0.94, 1.02), vec3(1.02, 1.01, 0.99), drift);
  s.albedo = mix(color, vec3(1.0), sparkle);
  s.roughness = mix(0.84, 0.15, sparkle);
  s.ao = 0.9 + 0.1 * drift;
  return s;
}
`;

/** Vertical tongue-and-groove boards, painted and weathered: freight car sides. */
const PLANKS = /* glsl */`
Surface measureSurface(vec2 face) {
  float boardW = uDomain.x / 12.0;
  float column = floor(face.x / boardW), f = fract(face.x / boardW);
  float id = hashTiledCell(vec2(column, uSeed), vec2(12.0, 1e4));
  float grain = tiledFbmAniso(face + column * 3.7, vec2(30.0, 1.0));
  float groove = 1.0 - smoothstep(0.0, 0.07, min(f, 1.0 - f));
  float wear = smoothstep(0.6, 0.85, tiledFbmAniso(face + uSeed, vec2(2.0, 0.7)));
  float drip = smoothstep(0.7, 0.9, tiledFbmAniso(face + 31.0, vec2(5.0, 0.35)));
  Surface s;
  s.height = 0.008 * grain - 0.03 * groove;
  vec3 paint = uColorA * (0.9 + 0.16 * id + 0.08 * (grain - 0.5)) * (1.0 - 0.18 * wear) * (1.0 - 0.12 * drip);
  s.albedo = paint * (1.0 - 0.55 * groove);
  s.roughness = 0.78 + 0.12 * wear;
  s.ao = 1.0 - 0.5 * groove;
  return s;
}
`;

/** Bare layered rock: slanting beds, a few cracks, gritty grain, pale mineral streaks. */
const CLIFF = /* glsl */`
Surface measureSurface(vec2 face) {
  vec2 warp = 0.9 * vec2(tiledFbm(face + uSeed, 1.2), tiledFbm(face + 4.0, 1.2));
  float beds = tiledFbmAniso(face + warp, vec2(0.35, 2.6));
  vec3 v = tiledVoronoi(face + warp, vec2(5.0, 4.0));
  float grit = tiledFbm(face + 11.0, 9.0);
  // Cracks come and go: whole cell outlines would read as paving.
  float crack = (1.0 - smoothstep(0.0, 0.05, v.y - v.x)) * smoothstep(0.5, 0.68, tiledFbm(face + 27.0, 1.1));
  float tone = tiledFbm(face + 21.0, 0.9);
  float streak = smoothstep(0.62, 0.85, tiledFbmAniso(face + 17.0, vec2(2.5, 0.35)));
  Surface s;
  s.height = 0.14 * beds + 0.03 * v.z + 0.06 * grit - 0.04 * crack;
  vec3 rock = mix(uColorB, uColorA, smoothstep(0.2, 0.7, 0.6 * beds + 0.4 * tone + 0.12 * (v.z - 0.5)));
  s.albedo = rock * (0.75 + 0.5 * grit) * (1.0 + 0.18 * streak) * (1.0 - 0.45 * crack);
  s.roughness = 0.92;
  s.ao = (1.0 - 0.4 * crack) * (0.75 + 0.25 * beds);
  return s;
}
`;

const BY_KIND: Record<HouseSurfaceKind, string> = {
  plaster: PLASTER, clapboard: CLAPBOARD, brick: BRICK, shingle: SHINGLE,
  paintedWood: PAINTED_WOOD, louver: LOUVER, stone: STONE, snow: SNOW, planks: PLANKS, cliff: CLIFF,
};

const MAIN = /* glsl */`
void main() {
  vec2 face = vUv * uDomain;
  Surface s = measureSurface(face);
  if (uOutput == 0) {
    gl_FragColor = vec4(clamp(s.albedo, 0.0, 1.0), 1.0);
  } else if (uOutput == 1) {
    // Height is in cm over a face in cm: slopes come out true to scale.
    vec2 e = uTexel * uDomain;
    float slopeU = (measureSurface(face + vec2(e.x, 0.0)).height - measureSurface(face - vec2(e.x, 0.0)).height) / (2.0 * e.x);
    float slopeV = (measureSurface(face + vec2(0.0, e.y)).height - measureSurface(face - vec2(0.0, e.y)).height) / (2.0 * e.y);
    gl_FragColor = vec4(normalize(vec3(-slopeU, -slopeV, 1.0)) * 0.5 + 0.5, 1.0);
  } else {
    gl_FragColor = vec4(s.ao, s.roughness, 0.0, 1.0);
  }
}
`;

export function buildSurfaceBakeShader(kind: HouseSurfaceKind): string {
  return `${PRELUDE}\n${BY_KIND[kind]}\n${MAIN}`;
}
