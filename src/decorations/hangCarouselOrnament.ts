import * as THREE from 'three';
import type { TreeSkeleton } from '../tree/generateTreeSkeleton';
import { buildCarousel } from './assets/kinds/carousel';
import { PartKit } from './assets/parts';
import { createSeededRng } from './assets/rng';
import { CENTIMETERS_TO_METERS, collectHangPoints } from './hangDecorationsOnTree';
import { mergeStaticMeshesByMaterial } from './mergeStaticMeshesByMaterial';

/**
 * One spinning carousel ornament on a lower branch, on the side that faces the room.
 * It animates (rotor spins, horses bob), so it is batched per moving part instead of as one mesh.
 */

export interface CarouselOrnament {
  group: THREE.Group;
  /** Where it hangs (tree space), so other decorations keep clear of it. */
  hangPoint: THREE.Vector3;
  animate(time: number, delta: number): void;
}

function hasAncestorNamed(object: THREE.Object3D, name: string, stopAt: THREE.Object3D): boolean {
  for (let current = object.parent; current && current !== stopAt; current = current.parent) {
    if (current.name === name) return true;
  }
  return false;
}

function pickLowerBranchFacingRoom(skeleton: TreeSkeleton): THREE.Vector3 {
  const candidates = collectHangPoints(skeleton).filter((p) => p.position.y > 0.62 && p.position.y < 0.9);
  // Most directly toward the camera side of the corner.
  candidates.sort((a, b) => (b.position.x + b.position.z) - (a.position.x + a.position.z));
  return (candidates[0]?.position ?? new THREE.Vector3(0.35, 0.75, 0.35)).clone();
}

export function hangCarouselOrnament(skeleton: TreeSkeleton): CarouselOrnament {
  const kit = new PartKit();
  const built = buildCarousel(kit, kit.root, createSeededRng(8), {
    seed: 8, radius: 5, horses: 6, colorA: '#b3122e', colorB: '#f2ede2', stripes: 8, spinSpeed: 0.35, bulbs: true, hook: true,
  }, false);

  // Batch each rigid moving piece on its own: horses, then the rotor around them, then the static base and hook.
  const rotor = kit.root.getObjectByName('carousel_rotor');
  kit.root.traverse((object) => {
    if (object.name === 'carousel_horse') mergeStaticMeshesByMaterial(object);
  });
  if (rotor) mergeStaticMeshesByMaterial(rotor, (mesh) => hasAncestorNamed(mesh, 'carousel_horse', rotor));
  mergeStaticMeshesByMaterial(kit.root, (mesh) => rotor !== undefined && hasAncestorNamed(mesh, 'carousel_rotor', kit.root));

  // The standard hook's origin is the point that rests on the branch.
  const hook = kit.root.getObjectByName('standard_hook')?.parent;
  const hookOffset = hook ? hook.position.clone() : new THREE.Vector3();
  kit.root.position.copy(hookOffset).multiplyScalar(-1);

  const hangPoint = pickLowerBranchFacingRoom(skeleton);
  const group = new THREE.Group();
  group.name = 'carousel-ornament';
  group.position.copy(hangPoint);
  group.scale.setScalar(CENTIMETERS_TO_METERS);
  group.rotation.y = Math.PI / 4;
  group.add(kit.root);
  return {
    group,
    hangPoint,
    animate: (time, delta) => built.animate?.(time, delta),
  };
}
