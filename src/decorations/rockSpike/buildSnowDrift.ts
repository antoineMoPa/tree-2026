import * as THREE from 'three';
import { sampleFractalNoise } from '../assets/rng';
import { measureStairAngle, type RockSpikeShape } from './shapeRockSpike';

/**
 * Snow piled against the spike's foot: high where the wind packed it, low where the stairs land,
 * rolling out in lumps until it slips under the village's foam. Units: cm, y = 0 at the ground.
 */

const ANGLE_STEPS = 56;
const RINGS = 14;
/** The drift starts this far inside the rock, so no gap shows. */
const ROCK_OVERLAP = 1.6;
const REACH = 13;
const PILE_HEIGHT = 4.2;
/** The foam dips up to 2.2 cm below y = 0: the drift's rim ends under it. */
const RIM_DEPTH = 2.6;

function measureDriftPoint(shape: RockSpikeShape, angle: number, t: number): { radius: number; height: number } {
  const x = Math.sin(angle), z = Math.cos(angle);
  const reach = REACH * (1 + 0.4 * sampleFractalNoise(x * 1.5, 3, z * 1.5, 2, shape.seed + 51));
  const radius = shape.footRadius - ROCK_OVERLAP + t * (reach + ROCK_OVERLAP);
  const stairFoot = measureStairAngle(shape, shape.stairTurns * Math.PI * 2);
  const fromStairs = Math.abs(THREE.MathUtils.euclideanModulo(angle - stairFoot + Math.PI, Math.PI * 2) - Math.PI);
  const cleared = 1 - 0.75 * (1 - THREE.MathUtils.smoothstep(fromStairs, 0.25, 0.75));
  const pile = PILE_HEIGHT * cleared * (0.75 + 0.6 * sampleFractalNoise(x * 1.8, 9, z * 1.8, 2, shape.seed + 61));
  const lumps = 1.5 * sampleFractalNoise(x * radius * 0.2, 5, z * radius * 0.2, 3, shape.seed + 71) * Math.sin(Math.PI * t);
  return { radius, height: pile * (1 - t) ** 2.2 + lumps - RIM_DEPTH * t ** 1.6 };
}

export function buildSnowDriftGeometry(shape: RockSpikeShape): THREE.BufferGeometry {
  const positions: number[] = [], uvs: number[] = [], colors: number[] = [], indices: number[] = [];
  for (let ring = 0; ring <= RINGS; ring++) {
    const t = ring / RINGS;
    // Snow in the crease against the rock sees less light.
    const crease = 1 - 0.4 * Math.exp(-Math.max(0, t - 0.1) / 0.09);
    // Toward the rim it takes the foam's duller tone and fades out, so no outline shows on the ground.
    const rim = THREE.MathUtils.smoothstep(t, 0.2, 0.8);
    const alpha = 1 - THREE.MathUtils.smoothstep(t, 0.35, 0.85);
    for (let step = 0; step < ANGLE_STEPS; step++) {
      const angle = (step / ANGLE_STEPS) * Math.PI * 2;
      const { radius, height } = measureDriftPoint(shape, angle, t);
      const x = Math.sin(angle) * radius, z = Math.cos(angle) * radius;
      positions.push(x, height, z);
      uvs.push(x * 0.06, z * 0.06);
      colors.push(crease * (1 - 0.22 * rim), crease * (1 - 0.2 * rim), crease * (1 - 0.14 * rim), alpha);
    }
  }
  for (let ring = 0; ring < RINGS; ring++) {
    for (let step = 0; step < ANGLE_STEPS; step++) {
      const a = ring * ANGLE_STEPS + step, b = ring * ANGLE_STEPS + ((step + 1) % ANGLE_STEPS);
      indices.push(a, a + ANGLE_STEPS, b, b, a + ANGLE_STEPS, b + ANGLE_STEPS);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}
