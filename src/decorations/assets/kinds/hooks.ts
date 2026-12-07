// The standard tree hook: one dark-green wire S-hook shared by every hung asset (balls keep their gold hook).
// The hang point (top of the upper crook, where it rests on a branch) is the origin; the asset attaches
// to the lower crook at y = -STANDARD_HOOK_DROP.
import * as THREE from 'three';
import { createTubeFactory } from '../geometry';
import { createSurfaceMaterial } from '../materials';
import type { PartKit } from '../parts';

export const STANDARD_HOOK_DROP = 3.2;
export const STANDARD_HOOK_COLOR = '#1d3b22';

export function addStandardHook(kit: PartKit, parent: THREE.Object3D): THREE.Mesh {
  const pts: THREE.Vector3[] = [];
  // Upper crook: opens downward on -x, rests on the branch at the origin.
  for (let a = Math.PI * 1.15; a >= 0; a -= Math.PI / 8) pts.push(new THREE.Vector3(0.5 * Math.cos(a), -0.5 + 0.5 * Math.sin(a), 0));
  pts.push(new THREE.Vector3(0.45, -1.2, 0), new THREE.Vector3(0.1, -2.2, 0));
  // Lower crook: opens upward on +x, holds the ornament's loop.
  for (let a = Math.PI; a <= Math.PI * 2.1; a += Math.PI / 8) pts.push(new THREE.Vector3(0.35 * Math.cos(a) + 0.35, -STANDARD_HOOK_DROP + 0.35 + 0.35 * Math.sin(a), 0));
  const curve = new THREE.CatmullRomCurve3(pts);
  return kit.addPart(parent, createTubeFactory(curve, 32, 0.06, 5), createSurfaceMaterial(STANDARD_HOOK_COLOR, 0.45, 0.3),
    { name: 'standard_hook', castShadow: false });
}
