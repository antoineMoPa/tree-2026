import * as THREE from "three";
import { TILED_NOISE } from "../glsl/noise";
import { bakeMaterialMaps, type BakedMapSet } from "../core/texture-baker";

/** Honed bluestone: dark grey with cloudy mottling, fine pits and faint veins. */
export const STONE_TILE_METERS = 0.7;

const HONED_STONE_SHADER = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform int uOutput;
uniform vec2 uTexel;
${TILED_NOISE}

float measureStoneHeight(vec2 face) {
  vec2 poreCell = tiledCell(face, 140.0);
  float pore = step(0.93, hash21(poreCell)) * (1.0 - smoothstep(0.1, 0.35, length(tiledFract(face, 140.0) - 0.5)));
  return 0.6 * tiledFbm(face, 22.0) - 0.8 * pore;
}

void main() {
  vec2 face = vUv * uDomain;
  float cloud = tiledFbm(face + 3.0, 3.0);
  float grain = tiledFbm(face, 40.0);
  float vein = 1.0 - smoothstep(0.0, 0.025, abs(tiledFbm(face + 11.0, 2.0) - 0.5));
  if (uOutput == 0) {
    vec3 base = mix(vec3(0.085, 0.09, 0.095), vec3(0.16, 0.16, 0.155), cloud);
    base *= 0.88 + 0.24 * grain;
    base = mix(base, vec3(0.24, 0.235, 0.22), vein * 0.35);
    gl_FragColor = vec4(base, 1.0);
  } else if (uOutput == 1) {
    vec2 e = uTexel * uDomain;
    float slopeU = (measureStoneHeight(face + vec2(e.x, 0.0)) - measureStoneHeight(face - vec2(e.x, 0.0))) / (2.0 * e.x);
    float slopeV = (measureStoneHeight(face + vec2(0.0, e.y)) - measureStoneHeight(face - vec2(0.0, e.y))) / (2.0 * e.y);
    gl_FragColor = vec4(normalize(vec3(-0.004 * slopeU, -0.004 * slopeV, 1.0)) * 0.5 + 0.5, 1.0);
  } else {
    gl_FragColor = vec4(1.0, 0.5 + 0.12 * grain - 0.1 * cloud, 0.0, 1.0);
  }
}
`;

export function bakeHonedStoneMaps(renderer: THREE.WebGLRenderer, size = 1024): BakedMapSet {
  return bakeMaterialMaps(renderer, HONED_STONE_SHADER, { uDomain: { value: new THREE.Vector2(1, 1) } }, ["albedo", "normal", "orm"], size);
}
