import { createSeededRng } from '../assets/rng';
import type { FirSpot } from './buildSnowyFirs';

/**
 * Places the grove around the home's rock: a few firs in the room at rest, the others added while the
 * zoom's camera looks up at the home from below (frameCinematicDive's GROVE_SWITCH). The way from the camera to the stairs and the window stays open.
 * Spike space: cm, origin at the rock's foot, +z = the house's front.
 */

const FIR_COUNT = 30;
/** This many small ones stand there from the start, with the two tall ones; the room at rest shows no more. */
const SMALL_STANDING = 3;
const BACK_Z = -52, FRONT_Z = 34;
const ROCK_CLEARANCE = 13;
const FIR_SPACING = 6.5;

/**
 * Two tall firs, one on each side of the camera's way, at the front edge of the snow. They always stand there: on the
 * way in they climb the sides of the frame, then slide out past its edges.
 */
const FRAMING_FIRS: readonly FirSpot[] = [
  { x: -25, z: 22, height: 24, girth: 0.8 },
  { x: 11, z: 22, height: 22, girth: 0.8 },
];
/** Keeps smaller firs out of the tall ones' skirts. */
const FRAMING_CLEARANCE = 10;

/** True where a fir would stand between the camera's path and the rock. */
function blocksViewOfSpike(x: number, z: number): boolean {
  return z > -2 && x > -0.42 * z - 12 && x < 0.05 * z + 11;
}

export function scatterFirsAroundSpike(isFree: (x: number, z: number) => boolean): { standing: FirSpot[]; hidden: FirSpot[] } {
  const rng = createSeededRng(77);
  const spots: FirSpot[] = [];
  for (let attempt = 0; attempt < 3000 && spots.length < FIR_COUNT; attempt++) {
    const x = rng.range(-46, 46), z = rng.range(BACK_Z, FRONT_Z);
    const size = rng.next();
    if (Math.hypot(x, z) < ROCK_CLEARANCE || blocksViewOfSpike(x, z) || !isFree(x, z)) continue;
    if (spots.some((spot) => Math.hypot(spot.x - x, spot.z - z) < FIR_SPACING)) continue;
    if (FRAMING_FIRS.some((fir) => Math.hypot(fir.x - x, fir.z - z) < FRAMING_CLEARANCE)) continue;
    // All under the frame at GROVE_SWITCH: from that low, nearer firs reach higher on screen, so they must be shorter.
    const tallest = 13 + 2.5 * ((FRONT_Z - z) / (FRONT_Z - BACK_Z));
    spots.push({ x, z, height: tallest * (0.72 + 0.28 * size) });
  }
  return { standing: [...FRAMING_FIRS, ...spots.slice(0, SMALL_STANDING)], hidden: spots.slice(SMALL_STANDING) };
}
