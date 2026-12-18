import * as THREE from 'three';
import { isOverSnowPatch, SNOW_PATCH_TOP } from '../decorations/buildFoamSnowPatch';
import { buildFallingSnow, type FallingSnow, type SnowStyle } from './buildFallingSnow';

/**
 * Snow that falls on the village only: over the foam pad, from just under the lowest branches.
 * Model scale, not life size (1:48 would be dust): flakes under a millimeter, falling a few cm/s,
 * swirling in eddies a few cm wide, so the houses and the train read as standing in a snowfall.
 */

const VILLAGE_SNOW: SnowStyle = { flakeCount: 2400, flakeSize: [0.003, 0.009], fallSpeed: 0.22, windStrength: 0.16, scale: 1 / 8,
  // Seen from the room it would read as noise over the floor: flakes show only once the village fills the view.
  fadeFar: [0.9, 2.0] };
/** Top of the falling volume (m): under the tree's lowest branches. */
const SNOWFALL_TOP = 0.42;

export function buildVillageSnowfall(wallX: number, wallZ: number): FallingSnow {
  return buildFallingSnow({
    min: new THREE.Vector3(wallX, SNOW_PATCH_TOP * 0.5, wallZ),
    max: new THREE.Vector3(1.6, SNOWFALL_TOP, 1.6),
    footprint: (x, z) => isOverSnowPatch(x, z, wallX, wallZ, 0.06),
  }, VILLAGE_SNOW);
}
