// Brick surface, evaluated in GLSL during the bake into albedo, roughness and micro-normal atlases.
// A simplified port of the brick material study (random_research/brick.html): running bond,
// per-brick firing variation, firing clouds, sand grain, bevelled irregular joints, recessed mortar,
// efflorescence near joints, contact shadow in the mortar, ground grime. Pores and chips are dropped.
import * as THREE from 'three';

export interface BrickStyle {
  clay: THREE.ColorRepresentation;
  mortar: THREE.ColorRepresentation;
  /** Brick length in cm (1:48 → 0.45 cm ≈ 21.5 cm real). */
  brickCm: number;
  /** 0..1: firing variation, efflorescence and grime. */
  wear: number;
  /** Added to the part's local position so courses line up across parts (walls ↔ gables). */
  offset?: readonly [number, number, number];
}

export const BRICK_GLSL = /* glsl */`
uniform vec3 u_clay;
uniform vec3 u_mortar;
uniform float u_brickCm;
uniform float u_wear;
uniform float u_seed;
uniform vec2 u_boundsY;
uniform vec3 u_offset;

float hash21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise2(vec2 p) {
  vec2 c = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(c), hash21(c + vec2(1.0, 0.0)), f.x), mix(hash21(c + vec2(0.0, 1.0)), hash21(c + vec2(1.0, 1.0)), f.x), f.y);
}

struct Brick { float height; vec3 albedo; float roughness; };

/** p, n in object space (cm). Bricks run along the wall; top faces get a plain mortar cap. */
Brick evaluateBrick(vec3 p, vec3 n) {
  vec3 q = p + u_offset;
  // Study units: brick 0.52 x 0.22 with a 0.03 joint.
  float k = 0.52 / u_brickCm;
  vec2 face = (abs(n.y) > 0.6 ? q.xz : vec2(abs(n.x) > abs(n.z) ? q.z : q.x, q.y)) * k;
  vec3 bond = vec3(0.52, 0.22, 0.03);
  float row = floor(face.y / bond.y);
  vec2 tile = vec2(face.x / bond.x + 0.5 * mod(row, 2.0), face.y / bond.y);
  vec2 cell = floor(tile);
  vec2 edge = min(fract(tile), 1.0 - fract(tile)) * bond.xy;
  float signedEdge = min(edge.x, edge.y) - bond.z * 0.5 + (noise2(face * 37.0) - 0.5) * 0.006;
  float clay = smoothstep(-0.0015, 0.0025, signedEdge);
  float sand = noise2(face * 64.0) - 0.5;
  float mortarHeight = 0.08 + 0.055 * noise2(face * 28.0);
  float clayHeight = 0.73 + 0.27 * smoothstep(0.0, 0.015, signedEdge) + 0.04 * sand;

  float batch = hash21(cell + u_seed);
  float cloud = noise2(face * 8.0 + cell * 0.31) - 0.5;
  float fired = 1.0 + (0.3 + 0.35 * u_wear) * (0.33 * (batch - 0.5) + 0.27 * cloud);
  vec3 clayColor = u_clay * fired * (1.0 + 0.24 * sand);
  float chalk = smoothstep(0.35, 0.75, noise2(face * 17.0 + 11.0)) * (1.0 - smoothstep(0.0, bond.z * 3.0, signedEdge));
  clayColor = mix(clayColor, vec3(0.78, 0.75, 0.69), 0.4 * u_wear * chalk);
  vec3 mortarColor = u_mortar * (0.91 + 0.16 * (noise2(face * 31.0) - 0.5));

  Brick b;
  b.height = mix(mortarHeight, clayHeight, clay);
  float contact = mix(0.78, 1.0, smoothstep(0.06, 0.85, b.height));
  float up = clamp((p.y - u_boundsY.x) / max(u_boundsY.y - u_boundsY.x, 0.001), 0.0, 1.0);
  float grime = (1.0 - smoothstep(0.0, 0.25, up + (noise2(face * vec2(3.0, 0.8)) - 0.5) * 0.15)) * (0.3 + 0.5 * u_wear);
  b.albedo = mix(mortarColor, clayColor, clay) * contact * (1.0 - 0.4 * grime);
  b.roughness = mix(0.97, 0.86 + 0.1 * abs(sand), clay);
  return b;
}

/** Joint depth in cm. */
float brickDepthCm() { return 0.09 * u_brickCm; }
`;

export function createBrickUniforms(style: BrickStyle, seed: number, boundsY: THREE.Vector2): Record<string, THREE.IUniform> {
  return {
    u_clay: { value: new THREE.Color(style.clay) },
    u_mortar: { value: new THREE.Color(style.mortar) },
    u_brickCm: { value: style.brickCm },
    u_wear: { value: style.wear },
    u_seed: { value: seed },
    u_boundsY: { value: boundsY },
    u_offset: { value: new THREE.Vector3(...(style.offset ?? [0, 0, 0])) },
  };
}
