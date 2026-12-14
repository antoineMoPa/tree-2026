import * as THREE from "three";
import { TILED_NOISE } from "../glsl/noise";
import { bakeMaterialMaps, type BakedMapSet } from "../core/texture-baker";

/**
 * Port of the metal surface study (metal-exploration/shader.js): same height
 * field per finish, the same jittered-capsule scratches and the same roughness
 * perturbation, baked to a tiling normal map and an ORM map.
 * F0 values come from the study's presets.
 */
export const METAL_STUDY_PRESETS = {
  /** Steel F0, cast/pitted finish, darkened to a blackened stove surface. */
  blackMetal: { f0: [0.56, 0.57, 0.58], finish: 4, roughness: 0.52, strength: 0.75, scratches: 0.3, textureScale: 2 },
  /** Gold F0 with the "Gold bullion" study: polished, light scratches. */
  gold: { f0: [1, 0.766, 0.336], finish: 0, roughness: 0.12, strength: 0.25, scratches: 0.2, textureScale: 2 },
} as const;

export type MetalPresetName = keyof typeof METAL_STUDY_PRESETS;

/** One baked tile covers this many meters of surface. */
export const METAL_TILE_METERS = 0.35;

const METAL_BAKE_SHADER = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform int uOutput;
uniform vec2 uTexel;
uniform int uFinish;
uniform float uRoughness, uStrength, uScratches, uTextureScale;
${TILED_NOISE}

// Study units: the tile spans one unit, so q = uv * textureScale as in the study.
float measureScratchCoverage(vec2 uv) {
  float pitch = 0.28;
  vec2 cells = max(vec2(1.0), floor(uTextureScale / pitch + 0.5));
  vec2 q = uv * cells;
  vec2 cell = floor(q);
  float coverage = 0.0;
  float aa = 0.6 * uTexel.x * cells.x;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 id = mod(cell + vec2(float(x), float(y)), cells);
      vec2 local = cell + vec2(float(x), float(y));
      float seed = hash21(id + 3.1);
      if (seed < 0.35) continue;
      vec2 center = local + vec2(0.12) + 0.76 * vec2(hash21(id + 7.0), hash21(id + 19.0));
      float angle = (hash21(id + 29.0) - 0.5) * 1.2;
      vec2 direction = vec2(cos(angle), sin(angle));
      float halfLength = 0.08 + 0.34 * hash21(id + 43.0);
      vec2 delta = q - center;
      float distanceToScratch = length(delta - direction * clamp(dot(delta, direction), -halfLength, halfLength));
      float radius = (0.0005 + 0.0009 * seed) / pitch * 4.0;
      float mark = (1.0 - smoothstep(max(0.0, radius - aa), radius + aa, distanceToScratch)) * min(1.0, radius / aa);
      coverage = max(coverage, mark);
    }
  }
  return coverage;
}

float measureHeight(vec2 uv) {
  vec2 face = uv * uDomain;
  float s = uTextureScale;
  float h = 0.000035 * (tiledFbm(face, 40.0 * s) - 0.5);
  if (uFinish == 3) h += 0.01 * (tiledNoise(face, 18.0 * s) - 0.5);
  if (uFinish == 4) h += 0.0025 * (tiledFbm(face, 55.0 * s) - 0.5);
  h -= uScratches * 0.0005 * measureScratchCoverage(uv);
  return h * uStrength;
}

void main() {
  vec2 uv = vUv;
  if (uOutput == 1) {
    vec2 e = uTexel;
    // Slope per study unit; the tile spans one study unit.
    float slopeU = (measureHeight(uv + vec2(e.x, 0.0)) - measureHeight(uv - vec2(e.x, 0.0))) / (2.0 * e.x);
    float slopeV = (measureHeight(uv + vec2(0.0, e.y)) - measureHeight(uv - vec2(0.0, e.y))) / (2.0 * e.y);
    vec3 normal = normalize(vec3(-slopeU, -slopeV, 1.0));
    gl_FragColor = vec4(normal * 0.5 + 0.5, 1.0);
    return;
  }
  vec2 face = uv * uDomain;
  float scratch = measureScratchCoverage(uv) * uScratches;
  float micro = tiledNoise(face, 48.0 * uTextureScale);
  float roughness = clamp(uRoughness + (micro - 0.5) * 0.12 * uStrength + scratch * 0.25, 0.025, 0.95);
  if (uFinish == 4) roughness = clamp(roughness + 0.08 * (tiledFbm(face, 9.0) - 0.5), 0.025, 0.95);
  gl_FragColor = vec4(1.0, roughness, 1.0, 1.0);
}
`;

export function bakeMetalMaps(renderer: THREE.WebGLRenderer, presetName: MetalPresetName, size = 512): BakedMapSet {
  const preset = METAL_STUDY_PRESETS[presetName];
  return bakeMaterialMaps(renderer, METAL_BAKE_SHADER, {
    uDomain: { value: new THREE.Vector2(1, 1) },
    uFinish: { value: preset.finish },
    uRoughness: { value: preset.roughness },
    uStrength: { value: preset.strength },
    uScratches: { value: preset.scratches },
    uTextureScale: { value: preset.textureScale },
  }, ["normal", "orm"], size);
}
