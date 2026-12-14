import * as THREE from "three";
import { TILED_NOISE } from "../glsl/noise";
import { bakeMaterialMaps, type BakedMapSet } from "../core/texture-baker";

/**
 * Charred bark: alligator cracks from stretched Voronoi cells. Glowing
 * cracks go to the emissive map. u runs around the log, v along it.
 */
const CHARRED_BARK_SHADER = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform int uOutput;
uniform vec2 uTexel;
${TILED_NOISE}

vec4 measureBark(vec2 uv) {
  vec2 face = uv * uDomain;
  // Strong domain warp breaks the Voronoi regularity; checks run across the grain.
  vec2 wobble = 0.16 * vec2(tiledFbm(face, 4.0), tiledFbm(face + 4.0, 4.0)) - 0.08;
  vec3 cells = tiledVoronoi(face + wobble, vec2(9.0, 22.0));
  vec3 fine = tiledVoronoi(face + 5.0 + wobble * 1.7, vec2(23.0, 47.0));
  float width = 0.01 + 0.06 * pow(tiledNoise(face + 9.0, 5.0), 2.0);
  float visible = smoothstep(0.3, 0.62, tiledFbm(face + 2.0, 3.0));
  float crack = max(1.0 - smoothstep(0.0, width, cells.y - cells.x),
                    0.6 * (1.0 - smoothstep(0.0, 0.02, fine.y - fine.x)) * step(0.62, tiledNoise(face, 8.0)));
  crack *= visible;
  float grain = tiledNoise(face * vec2(1.0, 0.12), 60.0);
  float plate = 1.0 - 0.25 * cells.x * cells.x;
  float height = plate * (1.0 - crack) * (0.85 + 0.15 * grain);
  return vec4(height, crack, cells.z, grain);
}

void main() {
  vec4 bark = measureBark(vUv);
  vec2 face = vUv * uDomain;
  float ash = smoothstep(0.55, 0.8, tiledFbm(face, 5.0)) * (1.0 - bark.y);
  float heat = smoothstep(0.35, 0.75, tiledFbm(face + 21.0, 3.0));
  if (uOutput == 0) {
    vec3 charcoal = vec3(0.028, 0.025, 0.022) * (0.7 + 0.6 * bark.z) * (0.8 + 0.4 * bark.w);
    vec3 ashColor = vec3(0.30, 0.29, 0.27) * (0.8 + 0.3 * bark.w);
    vec3 color = mix(charcoal, ashColor, ash * 0.6);
    gl_FragColor = vec4(color * (1.0 - 0.45 * bark.y), 1.0);
  } else if (uOutput == 1) {
    vec2 e = uTexel;
    float slopeU = (measureBark(vUv + vec2(e.x, 0.0)).x - measureBark(vUv - vec2(e.x, 0.0)).x) / (2.0 * e.x);
    float slopeV = (measureBark(vUv + vec2(0.0, e.y)).x - measureBark(vUv - vec2(0.0, e.y)).x) / (2.0 * e.y);
    gl_FragColor = vec4(normalize(vec3(-0.012 * slopeU, -0.012 * slopeV, 1.0)) * 0.5 + 0.5, 1.0);
  } else if (uOutput == 2) {
    gl_FragColor = vec4(mix(0.55, 1.0, 1.0 - bark.y), mix(0.9, 0.97, ash), 0.0, 1.0);
  } else {
    float glow = bark.y * heat * heat * (0.4 + 0.6 * bark.z);
    gl_FragColor = vec4(vec3(1.0, 0.32, 0.06) * glow, 1.0);
  }
}
`;

/** Ember bed: coal lumps in ash, glowing where lumps pack together. */
const EMBER_BED_SHADER = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform int uOutput;
uniform vec2 uTexel;
${TILED_NOISE}

vec3 measureCoals(vec2 uv) {
  vec2 face = uv * uDomain;
  vec3 lumps = tiledVoronoi(face, vec2(26.0, 14.0));
  vec3 grit = tiledVoronoi(face + 3.0, vec2(70.0, 38.0));
  float height = (1.0 - lumps.x * lumps.x) * 0.8 + 0.2 * (1.0 - grit.x);
  return vec3(height, lumps.z, lumps.y - lumps.x);
}

void main() {
  vec3 coals = measureCoals(vUv);
  vec2 face = vUv * uDomain;
  float hotZone = smoothstep(0.3, 0.75, tiledFbm(face, 4.0)) * smoothstep(0.0, 0.25, vUv.y) * smoothstep(0.0, 0.2, 1.0 - vUv.y);
  float ash = smoothstep(0.45, 0.7, tiledFbm(face + 9.0, 6.0));
  if (uOutput == 0) {
    vec3 coal = vec3(0.02, 0.018, 0.016) * (0.6 + 0.8 * coals.y);
    gl_FragColor = vec4(mix(coal, vec3(0.34, 0.33, 0.31), ash * 0.9), 1.0);
  } else if (uOutput == 1) {
    vec2 e = uTexel;
    float slopeU = (measureCoals(vUv + vec2(e.x, 0.0)).x - measureCoals(vUv - vec2(e.x, 0.0)).x) / (2.0 * e.x);
    float slopeV = (measureCoals(vUv + vec2(0.0, e.y)).x - measureCoals(vUv - vec2(0.0, e.y)).x) / (2.0 * e.y);
    gl_FragColor = vec4(normalize(vec3(-0.01 * slopeU, -0.01 * slopeV, 1.0)) * 0.5 + 0.5, 1.0);
  } else if (uOutput == 2) {
    gl_FragColor = vec4(mix(0.5, 1.0, coals.x), 0.95, 0.0, 1.0);
  } else {
    float crust = smoothstep(0.35, 0.9, coals.y);
    float seams = (1.0 - smoothstep(0.0, 0.08, coals.z)) * 0.35;
    float glow = hotZone * hotZone * (crust * coals.x + seams) * (1.0 - ash);
    gl_FragColor = vec4(vec3(1.0, 0.3, 0.05) * glow, 1.0);
  }
}
`;

export function bakeCharredBarkMaps(renderer: THREE.WebGLRenderer, size = 512): BakedMapSet {
  return bakeMaterialMaps(renderer, CHARRED_BARK_SHADER, { uDomain: { value: new THREE.Vector2(1, 1.6) } }, ["albedo", "normal", "orm", "emissive"], size);
}

export function bakeEmberBedMaps(renderer: THREE.WebGLRenderer, size = 1024): BakedMapSet {
  return bakeMaterialMaps(renderer, EMBER_BED_SHADER, { uDomain: { value: new THREE.Vector2(1.9, 1) } }, ["albedo", "normal", "orm", "emissive"], size);
}
