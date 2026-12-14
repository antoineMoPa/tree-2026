import * as THREE from "three";

/** World units are meters. The floor is y = 0 and the brick face is z = 0. */
export const OPENING = { left: -0.45, right: 0.45, bottom: 0.35, top: 1.1 } as const;
export const FIREBOX_DEPTH = 0.4;
export const LINER = 0.02;
/** Chimney breast depth: just enough to hold the firebox and its back liner. */
export const WALL_DEPTH = FIREBOX_DEPTH + 0.03;
/** Insert frame: how far the black metal surround reaches past the opening. */
export const FRAME = { side: 0.07, top: 1.19, bottom: 0.3 } as const;
/** Stone hearth below and stone cover above the brick border. */
export const HEARTH = { top: FRAME.bottom, front: 0.42, halfWidth: 0.96 } as const;
export const COVER = { bottom: FRAME.top, top: FRAME.top + 0.1, front: 0.1, halfWidth: 0.92 } as const;
/** One-brick border with staggered (toothed) outer edges, between hearth and cover. */
export const BRICK_BORDER = { courses: 8, brickLength: 0.206, brickHeight: 0.099, joint: 0.012, depth: 0.1, proud: 0.012 } as const;
export const FIREBOX_FLOOR_Y = OPENING.bottom + LINER;

/** The solver grid spans the firebox between the liners, from its floor into the throat. */
export const SIM_GRID = { columns: 128, rows: 184 } as const;
export const SIM_EXTENT = {
  width: OPENING.right - OPENING.left - 2 * LINER,
  height: 1.24,
  floorY: FIREBOX_FLOOR_Y,
} as const;

export interface LogSpec {
  start: THREE.Vector3;
  end: THREE.Vector3;
  radius: number;
  seed: number;
  /** Share of the fire's wood gas this log releases; the top log, most exposed to heat, burns hardest. */
  gasShare: number;
}

const GRATE_TOP = FIREBOX_FLOOR_Y + 0.085;

export const LOGS: readonly LogSpec[] = [
  { start: new THREE.Vector3(-0.31, GRATE_TOP + 0.068, -0.27), end: new THREE.Vector3(0.3, GRATE_TOP + 0.066, -0.25), radius: 0.068, seed: 1.3, gasShare: 0.42 },
  { start: new THREE.Vector3(-0.27, GRATE_TOP + 0.058, -0.13), end: new THREE.Vector3(0.27, GRATE_TOP + 0.06, -0.115), radius: 0.058, seed: 4.7, gasShare: 0.42 },
  { start: new THREE.Vector3(-0.21, GRATE_TOP + 0.168, -0.16), end: new THREE.Vector3(0.23, GRATE_TOP + 0.19, -0.27), radius: 0.05, seed: 8.2, gasShare: 0.85 },
];

export const GRATE = { top: GRATE_TOP, barRadius: 0.011, front: -0.06, back: -0.34, halfWidth: 0.28 } as const;

/** Converts a world point to solver meters: x centered on the opening, y up from the firebox floor. */
export function projectToSolverPlane(point: THREE.Vector3): THREE.Vector2 {
  return new THREE.Vector2(point.x, point.y - SIM_EXTENT.floorY);
}
