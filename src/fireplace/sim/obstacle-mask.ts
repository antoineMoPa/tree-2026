import * as THREE from "three";
import { LOGS, SIM_EXTENT, SIM_GRID, projectToSolverPlane } from "../scene/fireplace-layout";

/** Throat: the firebox narrows above the lintel into a flue this wide. */
const THROAT_START = 0.8;
const THROAT_END = 1.08;
const FLUE_HALF_WIDTH = 0.1;
/**
 * Logs at different depths overlap from the front. Full-size obstacles would trap
 * gas under the top log; in 3D it rises past it, so the solver sees thin cores only.
 */
const OBSTACLE_RADIUS_SCALE = 0.4;

function isInsideLogSilhouette(x: number, y: number): boolean {
  return LOGS.some(log => {
    const a = projectToSolverPlane(log.start), b = projectToSolverPlane(log.end);
    const abx = b.x - a.x, aby = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((x - a.x) * abx + (y - a.y) * aby) / (abx * abx + aby * aby)));
    return Math.hypot(x - a.x - abx * t, y - a.y - aby * t) < log.radius * OBSTACLE_RADIUS_SCALE;
  });
}

function isOutsideThroat(x: number, y: number): boolean {
  if (y < THROAT_START) return false;
  const t = Math.min(1, (y - THROAT_START) / (THROAT_END - THROAT_START));
  const halfWidth = THREE.MathUtils.lerp(SIM_EXTENT.width / 2, FLUE_HALF_WIDTH, t * t * (3 - 2 * t));
  return Math.abs(x) > halfWidth;
}

/** Solid cells (red = 255): the logs seen from the front and the throat walls. */
export function createObstacleMask(): { texture: THREE.DataTexture; solid: Uint8Array } {
  const { columns, rows } = SIM_GRID;
  const data = new Uint8Array(columns * rows * 4);
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const x = ((column + 0.5) / columns - 0.5) * SIM_EXTENT.width;
      const y = ((row + 0.5) / rows) * SIM_EXTENT.height;
      const index = (row * columns + column) * 4;
      data[index] = isInsideLogSilhouette(x, y) || isOutsideThroat(x, y) ? 255 : 0;
      data[index + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(data, columns, rows, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.needsUpdate = true;
  return { texture, solid: data };
}
