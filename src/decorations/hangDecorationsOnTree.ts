import * as THREE from 'three';
import { computeConeOcclusion, samplePolylineAt, type TreeSkeleton } from '../tree/generateTreeSkeleton';
import { PartKit } from './assets/parts';
import { createSeededRng } from './assets/rng';
import { addHungDecoration, addStarTopper } from './assets/kinds/treeDecor';
import { mergeStaticMeshesByMaterial } from './mergeStaticMeshesByMaterial';

/** The asset kits are authored in centimeters; the room is in meters. */
export const CENTIMETERS_TO_METERS = 0.01;

const HUNG_DECORATION_MIX: ReadonlyArray<{ kind: string; count: number; spacing: number }> = [
  { kind: 'ball', count: 58, spacing: 0.15 },
  { kind: 'glass icicle', count: 14, spacing: 0.12 },
  { kind: 'snowflake', count: 10, spacing: 0.16 },
  { kind: 'candy cane', count: 10, spacing: 0.14 },
  { kind: 'pinecone', count: 8, spacing: 0.14 },
];

export interface HangPoint {
  position: THREE.Vector3;
}

/**
 * Candidate hang points: on twigs near the outer surface of the foliage, where a real person
 * would hang an ornament, and on the side of the tree that faces the room.
 */
export function collectHangPoints(skeleton: TreeSkeleton): HangPoint[] {
  const points: HangPoint[] = [];
  const point = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  for (const limb of skeleton.limbs) {
    if (limb.order !== 1 && limb.order !== 2) continue;
    for (const s of [0.55, 0.7, 0.85]) {
      samplePolylineAt(limb.points, s, point, tangent);
      const facesRoom = point.x + point.z > -0.35;
      const insideHeightBand = point.y > 0.5 && point.y < skeleton.shape.height - 0.25;
      if (!facesRoom || !insideHeightBand) continue;
      if (computeConeOcclusion(skeleton, point) < 0.82) continue;
      points.push({ position: point.clone() });
    }
  }
  return points;
}

function pickSpacedHangPoints(candidates: HangPoint[], taken: THREE.Vector3[], count: number, spacing: number, random: () => number): HangPoint[] {
  const picked: HangPoint[] = [];
  for (let attempt = 0; attempt < count * 40 && picked.length < count; attempt++) {
    const candidate = candidates[Math.floor(random() * candidates.length)];
    if (!candidate) break;
    if (taken.some((p) => p.distanceTo(candidate.position) < spacing)) continue;
    taken.push(candidate.position);
    picked.push(candidate);
  }
  return picked;
}

/** `reserved`: spots already taken (e.g. the carousel) that other decorations keep clear of. */
export function hangDecorationsOnTree(skeleton: TreeSkeleton, reserved: THREE.Vector3[] = []): { group: THREE.Group; drawCallsBefore: number; drawCallsAfter: number } {
  const rng = createSeededRng(2026);
  const kit = new PartKit();
  const group = kit.root;
  group.name = 'tree-decorations';

  const candidates = collectHangPoints(skeleton);
  const taken: THREE.Vector3[] = [...reserved];
  for (const { kind, count, spacing } of HUNG_DECORATION_MIX) {
    for (const hangPoint of pickSpacedHangPoints(candidates, taken, count, spacing, rng.next)) {
      const holder = new THREE.Group();
      holder.position.copy(hangPoint.position);
      holder.scale.setScalar(CENTIMETERS_TO_METERS);
      // Face the decoration away from the trunk so flat pieces (snowflakes, canes) show their face.
      holder.rotation.y = Math.atan2(hangPoint.position.x, hangPoint.position.z) + rng.range(-0.5, 0.5);
      group.add(holder);
      addHungDecoration(kit, holder, rng, kind, { seed: rng.int(1, 9999), glow: 1.5, frost: true });
    }
  }

  const topper = new THREE.Group();
  topper.position.set(0, skeleton.shape.height - 0.065, 0);
  topper.scale.setScalar(CENTIMETERS_TO_METERS);
  topper.rotation.y = Math.PI / 4; // face the room diagonal
  group.add(topper);
  addStarTopper(kit, topper, 2.2, false);

  const { before, after } = mergeStaticMeshesByMaterial(group);
  return { group, drawCallsBefore: before, drawCallsAfter: after };
}
