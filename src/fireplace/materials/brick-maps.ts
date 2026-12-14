import * as THREE from "three";
import { TILED_NOISE } from "../glsl/noise";
import { bakeMaterialMaps, type BakedMapSet } from "../core/texture-baker";

/**
 * Port of the brick material study (random_research/brick.html): same bond,
 * relief, porosity, firing and efflorescence model, with its default sliders.
 * The study raymarches the material live; here it bakes into tiling maps.
 */
export const BRICK_STUDY_DEFAULTS = {
  brickWidth: 0.52,
  courseHeight: 0.25,
  mortarWidth: 0.03,
  wear: 0.42,
  jointDepth: 0.038,
  edgeRounding: 0.015,
  porosity: 0.62,
  firing: 0.48,
  efflorescence: 0.16,
  mortarColor: [0xb3 / 255, 0xab / 255, 0xa0 / 255] as const,
} as const;

/** 4 bricks by 8 courses tile seamlessly; the study's units map to meters with this factor. */
export const BRICKS_PER_TILE = 4;
export const COURSES_PER_TILE = 8;
const STUDY_UNIT_IN_METERS = 0.42;

export const BRICK_TILE_METERS = new THREE.Vector2(
  BRICKS_PER_TILE * BRICK_STUDY_DEFAULTS.brickWidth * STUDY_UNIT_IN_METERS,
  COURSES_PER_TILE * BRICK_STUDY_DEFAULTS.courseHeight * STUDY_UNIT_IN_METERS,
);

const BRICK_BAKE_SHADER = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform int uOutput;
uniform vec2 uTexel;
uniform vec4 uBond;     // brick width, course height, mortar width, wear
uniform vec4 uRelief;   // joint depth, edge rounding, porosity, firing
uniform vec4 uMineral;  // mortar rgb, efflorescence
${TILED_NOISE}

vec2 measureBrickMicroHeight(vec2 face) {
  vec2 poreCell = tiledCell(face, 83.0);
  vec2 poreCenter = vec2(hash21(poreCell + vec2(11.0, 3.0)), hash21(poreCell + vec2(4.0, 17.0)));
  float poreDistance = length(tiledFract(face, 83.0) - poreCenter);
  float pit = step(mix(0.97, 0.76, uRelief.z), hash21(poreCell)) * (1.0 - smoothstep(0.12, 0.38, poreDistance));
  float smallGrain = tiledNoise(face, 69.0) - 0.5;
  return vec2(pit, -uRelief.z * (0.22 * pit + 0.11 * max(-smallGrain, 0.0)));
}

struct BrickProfile { float height; float clay; float edge; float pit; vec2 cell; };

BrickProfile measureBrickProfile(vec2 face) {
  float width = uBond.x, height = uBond.y;
  float joint = clamp(uBond.z, 0.001, min(width, height) * 0.3);
  float row = floor(face.y / height);
  vec2 tile = vec2(face.x / width + 0.5 * mod(row, 2.0), face.y / height);
  vec2 cell = mod(floor(tile), vec2(${BRICKS_PER_TILE}.0, ${COURSES_PER_TILE}.0));
  vec2 edge = min(fract(tile), 1.0 - fract(tile)) * vec2(width, height);
  float distanceToJoint = min(edge.x, edge.y);
  float irregular = (tiledNoise(face, 37.0) - 0.5) * uBond.w * 0.012;
  float chip = step(0.79, hash21(tiledCell(face, 53.0))) * uBond.w
    * (1.0 - smoothstep(joint * 0.5, joint * 2.0, distanceToJoint)) * 0.008;
  float signedEdge = distanceToJoint - joint * 0.5 + irregular - chip;
  float clay = smoothstep(-0.0015, 0.0025, signedEdge);
  vec2 micro = measureBrickMicroHeight(face);
  float mortarHeight = 0.08 + 0.055 * tiledNoise(face, 28.0);
  float clayHeight = 0.73 + 0.27 * smoothstep(0.0, max(uRelief.y, 0.002), signedEdge) + micro.y;
  BrickProfile result;
  result.height = clamp(mix(mortarHeight, clayHeight, clay), 0.0, 1.0);
  result.clay = clay;
  result.edge = signedEdge;
  result.pit = micro.x;
  result.cell = cell;
  return result;
}

void main() {
  vec2 face = vUv * uDomain;
  BrickProfile p = measureBrickProfile(face);
  float batch = hash21(p.cell);
  float firingCloud = tiledNoise(face + p.cell * 0.31, 8.0) - 0.5;
  float sand = tiledNoise(face, 64.0) - 0.5;
  float fired = 1.0 + uRelief.w * (0.33 * (batch - 0.5) + 0.27 * firingCloud);
  vec3 clayColor = vec3(0.51, 0.19, 0.14) * fired * (1.0 + 0.24 * sand - 0.38 * p.pit * uRelief.z);
  float chalk = smoothstep(0.35, 0.75, tiledNoise(face + vec2(11.0, 3.0), 17.0))
    * (1.0 - smoothstep(0.0, max(uBond.z * 3.0, 0.01), p.edge));
  clayColor = mix(clayColor, vec3(0.78, 0.75, 0.69), uMineral.w * chalk * 0.36);
  vec3 mortarColor = uMineral.rgb * (0.91 + 0.16 * (tiledNoise(face, 31.0) - 0.5));

  if (uOutput == 0) {
    gl_FragColor = vec4(mix(mortarColor, clayColor, p.clay), 1.0);
  } else if (uOutput == 1) {
    vec2 step = uTexel * uDomain;
    float slopeU = (measureBrickProfile(face + vec2(step.x, 0.0)).height - measureBrickProfile(face - vec2(step.x, 0.0)).height) / (2.0 * step.x);
    float slopeV = (measureBrickProfile(face + vec2(0.0, step.y)).height - measureBrickProfile(face - vec2(0.0, step.y)).height) / (2.0 * step.y);
    vec3 normal = normalize(vec3(-uRelief.x * slopeU, -uRelief.x * slopeV, 1.0));
    gl_FragColor = vec4(normal * 0.5 + 0.5, 1.0);
  } else {
    float roughness = clamp(mix(0.97, 0.88 + 0.06 * uRelief.z * abs(sand) + 0.20 * p.pit, p.clay), 0.65, 1.0);
    float contact = mix(0.62, 1.0, smoothstep(0.06, 0.85, p.height));
    gl_FragColor = vec4(contact, roughness, 0.0, 1.0);
  }
}
`;

export function bakeBrickMaps(renderer: THREE.WebGLRenderer, size = 1024): BakedMapSet {
  const d = BRICK_STUDY_DEFAULTS;
  return bakeMaterialMaps(renderer, BRICK_BAKE_SHADER, {
    uDomain: { value: new THREE.Vector2(BRICKS_PER_TILE * d.brickWidth, COURSES_PER_TILE * d.courseHeight) },
    uBond: { value: new THREE.Vector4(d.brickWidth, d.courseHeight, d.mortarWidth, d.wear) },
    uRelief: { value: new THREE.Vector4(d.jointDepth, d.edgeRounding, d.porosity, d.firing) },
    uMineral: { value: new THREE.Vector4(...d.mortarColor, d.efflorescence) },
  }, ["albedo", "normal", "orm"], size);
}

/**
 * UV rectangle of one brick's clay face inside the baked tile, inset past the
 * mortar joint and the edge rounding (the geometry rounds its own edges).
 */
export function findBrickFaceUvRect(index: number): THREE.Box2 {
  const d = BRICK_STUDY_DEFAULTS;
  const course = index % COURSES_PER_TILE;
  const stagger = course % 2 === 1 ? 0.5 : 0;
  // Odd courses shift by half a brick; start at brick 1 so the face stays inside the tile.
  const brick = (Math.floor(index / COURSES_PER_TILE) % (BRICKS_PER_TILE - 1)) + 1;
  const inset = d.mortarWidth * 0.5 + d.edgeRounding;
  const domainX = BRICKS_PER_TILE * d.brickWidth, domainY = COURSES_PER_TILE * d.courseHeight;
  const x0 = (brick - stagger) * d.brickWidth + inset, x1 = (brick + 1 - stagger) * d.brickWidth - inset;
  const y0 = course * d.courseHeight + inset, y1 = (course + 1) * d.courseHeight - inset;
  return new THREE.Box2(new THREE.Vector2(x0 / domainX, y0 / domainY), new THREE.Vector2(x1 / domainX, y1 / domainY));
}
