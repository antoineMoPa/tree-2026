import { MathUtils } from 'three';
import { sampleFractalNoise, sampleValueNoise } from '../assets/rng';

/**
 * The shape of the rock spike, as a radius for every (angle, height). Units: cm, 1:48.
 * Angles turn from +z (the house's front) toward +x. The stairs wind down from a landing at the top:
 * the rock is cut back above them and bulges out under them, so they read as carved from it.
 */

export interface RockSpikeShape {
  /** Height of the flat top, where the house stands. */
  height: number;
  /** The rock goes on this far below y = 0, into uneven ground. */
  rootDepth: number;
  topRadius: number;
  waistRadius: number;
  footRadius: number;
  /** Angle of the landing where the stairs reach the top. Its sign is the side the stairs arrive from. */
  landingAngle: number;
  /** Half width of the landing, in radians. */
  landingHalfAngle: number;
  stairTurns: number;
  stairWidth: number;
  stepRise: number;
  seed: number;
}

export const DEFAULT_ROCK_SPIKE: RockSpikeShape = {
  height: 20, rootDepth: 2.5, topRadius: 6.5, waistRadius: 4.1, footRadius: 7.8,
  landingAngle: 0.62, landingHalfAngle: 0.2, stairTurns: 1.2, stairWidth: 1.7, stepRise: 0.5, seed: 11,
};

const TURN = Math.PI * 2;
/** Clear height cut into the rock over the stairs: a 1:48 person is under 4 cm. */
const STAIR_HEADROOM = 3.6;
/** The rock ledge under the stairs tapers back into the spike over this height. */
const LEDGE_TAPER = 3.4;
const STRATUM_HEIGHT = 2.5;

/** Smooth outline without crags: wide foot, slim waist, slightly wider top. */
export function measureSpikeRadius(shape: RockSpikeShape, y: number): number {
  const t = MathUtils.clamp(y / shape.height, 0, 1);
  const waistAt = 0.72;
  const radius = t < waistAt
    ? shape.waistRadius + (shape.footRadius - shape.waistRadius) * (1 - t / waistAt) ** 1.7
    : MathUtils.lerp(shape.waistRadius, shape.topRadius, MathUtils.smoothstep(t, waistAt, 1));
  return radius + 2.2 * Math.exp(-(y + shape.rootDepth) / 0.9);
}

export function measureStairInnerRadius(shape: RockSpikeShape, y: number): number {
  return measureSpikeRadius(shape, Math.max(0.5, y)) + 0.15;
}

export function countSpikeSteps(shape: RockSpikeShape): number {
  // Down past y = 0: the last steps sink into the snow.
  return Math.ceil((shape.height + 1.5) / shape.stepRise);
}

/** Angle covered by one step. */
export function measureStepAngle(shape: RockSpikeShape): number {
  return (shape.stairTurns * TURN * shape.stepRise) / shape.height;
}

/** Where the arc `descent` (radians walked down from the landing's edge) lies around the spike. */
export function measureStairAngle(shape: RockSpikeShape, descent: number): number {
  const side = Math.sign(shape.landingAngle) || 1;
  return shape.landingAngle - side * (shape.landingHalfAngle + descent);
}

/** Flat facets that differ from one rock stratum to the next: ledges where a stratum sits further in. */
function measureCrag(shape: RockSpikeShape, angle: number, y: number): number {
  const ringX = Math.sin(angle), ringZ = Math.cos(angle);
  const lifted = y / STRATUM_HEIGHT + 0.55 * sampleFractalNoise(ringX * 1.4, 0, ringZ * 1.4, 2, shape.seed);
  const stratum = Math.floor(lifted);
  const measureStratum = (index: number): number => {
    const facets = 11;
    const cell = (((angle / TURN) % 1) + 1) % 1 * facets + 0.37 * (index % 3);
    const corner = (i: number): number => sampleValueNoise(((i % facets) + facets) % facets, index, 5, shape.seed + 3);
    return MathUtils.lerp(corner(Math.floor(cell)), corner(Math.floor(cell) + 1), cell - Math.floor(cell));
  };
  const step = MathUtils.smoothstep(lifted - stratum, 0.86, 1);
  const facets = MathUtils.lerp(measureStratum(stratum), measureStratum(stratum + 1), step);
  const rough = sampleFractalNoise(ringX * 7, y * 0.9, ringZ * 7, 3, shape.seed + 9);
  return 0.2 + 0.85 * facets + 0.22 * rough;
}

export interface SpikeSurface {
  radius: number;
  /** 1 right where the steps lie: no loose snow there, the steps carry their own. */
  underStairs: number;
}

export function measureSpikeSurface(shape: RockSpikeShape, angle: number, y: number): SpikeSurface {
  const smooth = measureSpikeRadius(shape, y);
  let radius = smooth + measureCrag(shape, angle, y);
  let underStairs = 0;
  const side = Math.sign(shape.landingAngle) || 1;
  const stepAngle = measureStepAngle(shape);
  const lastDescent = countSpikeSteps(shape) * stepAngle;
  // Arc walked down from the landing's edge; negative on the landing itself.
  const landingArc = 2 * shape.landingHalfAngle;
  const first = MathUtils.euclideanModulo(side * (shape.landingAngle - angle) - shape.landingHalfAngle + landingArc, TURN) - landingArc;
  for (let descent = first; descent < lastDescent; descent += TURN) {
    const onLanding = descent < 0;
    const ledgeY = onLanding ? shape.height : shape.height - (descent / stepAngle + 1) * shape.stepRise - 0.1;
    const above = y - ledgeY;
    if (above > 0 && above < STAIR_HEADROOM) {
      const cut = 1 - MathUtils.smoothstep(above, STAIR_HEADROOM - 0.9, STAIR_HEADROOM);
      radius = Math.min(radius, MathUtils.lerp(radius, measureStairInnerRadius(shape, y), cut));
    } else if (above <= 0 && above > -LEDGE_TAPER) {
      const rough = 0.16 * sampleFractalNoise(Math.sin(angle) * 9, y * 1.3, Math.cos(angle) * 9, 2, shape.seed + 21);
      const ledge = measureStairInnerRadius(shape, ledgeY) + shape.stairWidth - 0.2 + rough;
      radius = Math.max(radius, MathUtils.lerp(ledge, smooth, MathUtils.smoothstep(-above, 0.5, LEDGE_TAPER)));
    }
    if (!onLanding) underStairs = Math.max(underStairs, 1 - MathUtils.smoothstep(Math.abs(above), 0.6, 1.0));
  }
  return { radius, underStairs };
}
