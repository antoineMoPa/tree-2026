import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createStaticFactory } from '../../geometry';
import type { PartKit } from '../../parts';

/**
 * Christmas bulbs for the train cars: every bulb of a car in one mesh, colored per vertex,
 * with one bright unlit material that the bloom picks up. One draw per car for all its lights.
 */

const BULB_COLORS = ['#ff2a1a', '#ffc94a', '#3ddc6a', '#3fa4ff', '#ff8a3d'].map((c) => new THREE.Color(c));

export function createBulbStringMaterial(): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(1, 1, 1).multiplyScalar(4) });
}

/** Points evenly spaced from `from` to `to`, `count` + 1 of them, sagging by `sag` in the middle. */
export function spaceBulbsAlong(from: THREE.Vector3, to: THREE.Vector3, count: number, sag = 0): THREE.Vector3[] {
  return Array.from({ length: count + 1 }, (_, i) => {
    const t = i / count;
    return from.clone().lerp(to, t).setY(from.y + (to.y - from.y) * t - sag * 4 * t * (1 - t));
  });
}

export function addBulbString(kit: PartKit, parent: THREE.Object3D, spots: readonly THREE.Vector3[], material: THREE.Material, radius = 0.07, colorOffset = 0): void {
  if (spots.length === 0) return;
  const bulbs = spots.map((spot, i) => {
    const g = new THREE.SphereGeometry(radius, 7, 5).toNonIndexed();
    g.translate(spot.x, spot.y, spot.z);
    const color = BULB_COLORS[(i + colorOffset) % BULB_COLORS.length]!;
    const colors = new Float32Array(g.getAttribute('position').count * 3);
    for (let k = 0; k < colors.length; k += 3) colors.set([color.r, color.g, color.b], k);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return g;
  });
  const merged = mergeGeometries(bulbs)!;
  kit.addPart(parent, createStaticFactory(() => merged), material, { name: 'bulb_string', castShadow: false });
}
