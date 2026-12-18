import * as THREE from 'three';
import { createStaticFactory, createSweptProfileGeometry } from '../geometry';
import { createSnowMaterial, createSurfaceMaterial, getGlowPoolTexture } from '../materials';
import type { PartKit } from '../parts';
import type { Rng } from '../rng';
import { defineAsset } from '../types';
import type { HouseSurfaceLibrary } from '../houseSurfaces/bakeHouseSurfaces';
import { createChristmasMaterials, type ChristmasMaterials } from './houseChristmas';
import { createBulbStringMaterial } from './train/trainDecor';
import { buildLocomotive } from './train/trainLocomotive';
import { GAUGE, createWheelsetMaterial } from './train/trainRunningGear';
import { buildWagon, type WagonKind } from './train/trainWagons';

type TrainParams = {
  seed: number; radius: number; straight: number; wagons: number; speed: number; locoColor: string; headlight: boolean;
};

export interface TrackPath { length: number; pointAt(s: number, out: THREE.Vector3): THREE.Vector3 }

/** Oval of two straights and two half circles, parameterized by arc length (cm). */
export function createOvalTrackPath(radius: number, straight: number): TrackPath {
  const half = straight / 2, arc = Math.PI * radius;
  const length = 2 * straight + 2 * arc;
  return {
    length,
    pointAt(s, out) {
      s = ((s % length) + length) % length;
      if (s < straight) return out.set(-half + s, 0, radius);
      s -= straight;
      if (s < arc) { const a = s / radius; return out.set(half + radius * Math.sin(a), 0, radius * Math.cos(a)); }
      s -= arc;
      if (s < straight) return out.set(half - s, 0, -radius);
      s -= straight;
      const a = s / radius;
      return out.set(-half - radius * Math.sin(a), 0, -radius * Math.cos(a));
    },
  };
}

function addTrack(kit: PartKit, root: THREE.Object3D, path: TrackPath) {
  const steps = Math.ceil(path.length / 0.8);
  const center: THREE.Vector3[] = [];
  for (let i = 0; i < steps; i++) center.push(path.pointAt((i / steps) * path.length, new THREE.Vector3()));
  const railProfile = [new THREE.Vector2(-0.12, 0), new THREE.Vector2(0.12, 0), new THREE.Vector2(0.05, 0.1), new THREE.Vector2(0.05, 0.32),
    new THREE.Vector2(0.1, 0.36), new THREE.Vector2(0.1, 0.46), new THREE.Vector2(-0.1, 0.46), new THREE.Vector2(-0.1, 0.36),
    new THREE.Vector2(-0.05, 0.32), new THREE.Vector2(-0.05, 0.1)];
  for (const side of [-1, 1]) {
    const offset = railProfile.map((p) => new THREE.Vector2(p.x + (side * GAUGE) / 2, p.y + 0.35));
    kit.addPart(root, createStaticFactory(() => createSweptProfileGeometry(center, offset, true)),
      new THREE.MeshStandardMaterial({ color: '#9a9ea4', roughness: 0.35, metalness: 1, side: THREE.DoubleSide }), { name: 'rail' });
  }
  root.add(buildTiesAsTopQuads(path));
}

/**
 * Ties as flat quads (one per tie, 2 triangles) under the rail feet, merged into one mesh:
 * from the room's viewing height only their tops show, so boxes would waste 5/6 of their faces.
 */
function buildTiesAsTopQuads(path: TrackPath): THREE.Mesh {
  const TIE_LENGTH = GAUGE + 1.6, TIE_WIDTH = 0.6, TIE_TOP = 0.34;
  const tieCount = Math.floor(path.length / 1.3);
  const positions = new Float32Array(tieCount * 12);
  const colors = new Float32Array(tieCount * 12);
  const indices: number[] = [];
  const center = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
  const along = new THREE.Vector3(), across = new THREE.Vector3();
  const color = new THREE.Color();
  for (let i = 0; i < tieCount; i++) {
    const s = (i / tieCount) * path.length;
    path.pointAt(s, center); path.pointAt(s - 0.3, a); path.pointAt(s + 0.3, b);
    along.subVectors(b, a).setY(0).normalize().multiplyScalar(TIE_WIDTH / 2);
    across.set(-along.z, 0, along.x).normalize().multiplyScalar(TIE_LENGTH / 2);
    const corners = [
      center.clone().sub(along).sub(across), center.clone().add(along).sub(across),
      center.clone().add(along).add(across), center.clone().sub(along).add(across),
    ];
    // Weathered, slightly uneven wood: each tie gets its own shade.
    color.setHSL(0.075, 0.32, 0.3 + Math.sin(i * 12.9898) * 0.05);
    corners.forEach((corner, k) => {
      positions.set([corner.x, TIE_TOP, corner.z], (i * 4 + k) * 3);
      colors.set([color.r, color.g, color.b], (i * 4 + k) * 3);
    });
    const base = i * 4;
    // Wound so the face points up whichever way the path turns.
    const upward = across.clone().cross(along).y < 0;
    if (upward) indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    else indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const ties = new THREE.Mesh(geometry, createSurfaceMaterial('#ffffff', 0.92, 0, { vertexColors: true }));
  ties.name = 'ties';
  ties.castShadow = false;
  ties.receiveShadow = true;
  return ties;
}

export interface TrainDressing {
  surfaces?: HouseSurfaceLibrary;
  christmas?: ChristmasMaterials;
}

/** Locomotive, tender, then the wagons: boxcar and gondola as many as asked, the caboose last. */
function listWagonKinds(count: number): WagonKind[] {
  const middle: WagonKind[] = ['gift gondola', 'boxcar'];
  const kinds: WagonKind[] = ['tender'];
  for (let i = 0; i < count; i++) kinds.push(i === count - 1 ? 'caboose' : middle[i % middle.length]!);
  return kinds;
}

export function buildTrain(kit: PartKit, root: THREE.Object3D, rng: Rng, p: TrainParams, withLights: boolean, dressing: TrainDressing = {}) {
  const path = createOvalTrackPath(p.radius, p.straight);
  addTrack(kit, root, path);
  const christmas = dressing.christmas ?? createChristmasMaterials(createSnowMaterial(), new THREE.Color('#ffb35c'));
  const bulbs = createBulbStringMaterial();
  const wheelMaterial = createWheelsetMaterial();
  const locomotive = buildLocomotive(kit, rng, { headlight: p.headlight, withLights, christmas, bulbs, wheelMaterial });
  const context = { kit, rng, christmas, bulbs, wheelMaterial, surfaces: dressing.surfaces ?? null };
  const cars: Array<{ object: THREE.Object3D; wheels: THREE.Mesh[]; wheelRadius: number; length: number }> = [
    { object: locomotive.loco, wheels: locomotive.wheels, wheelRadius: locomotive.wheelRadius, length: locomotive.length },
    ...listWagonKinds(p.wagons).map((kind) => {
      const built = buildWagon(context, kind);
      return { object: built.car, wheels: built.wheels, wheelRadius: built.wheelRadius, length: built.length };
    }),
  ];
  const offsets: number[] = [];
  let off = 0;
  for (const c of cars) { off += c.length / 2; offsets.push(off); off += c.length / 2 + 0.6; root.add(c.object); }

  // Soft blob under each car: the scene renders its shadow maps once, so moving cars can't use them.
  const blobMaterial = new THREE.MeshBasicMaterial({ map: getGlowPoolTexture(), color: '#000000', transparent: true, opacity: 0.55, depthWrite: false });
  for (const c of cars) {
    const blob = new THREE.Mesh(new THREE.PlaneGeometry(c.length * 1.15, 6), blobMaterial);
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = -0.4; // just above the ties, relative to the railhead
    blob.name = 'car_blob_shadow';
    blob.renderOrder = 1;
    c.object.add(blob);
  }

  let head = 0;
  let driverAngle = 0;
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  const place = (distance: number) => {
    head += distance;
    driverAngle -= distance / locomotive.wheelRadius;
    cars.forEach((c, i) => {
      const s = head - offsets[i]!;
      path.pointAt(s + c.length * 0.32, a); path.pointAt(s - c.length * 0.32, b);
      c.object.position.addVectors(a, b).multiplyScalar(0.5);
      c.object.position.y = 0.8; // railhead height
      c.object.rotation.y = Math.atan2(-(a.z - b.z), a.x - b.x);
      for (const w of c.wheels) w.rotation.z -= (distance / c.wheelRadius) * ((w.userData.turnScale as number | undefined) ?? 1);
    });
    locomotive.rods.update(driverAngle);
  };
  place(0);
  return {
    animate: (_t: number, dt: number) => place(p.speed * dt),
  };
}

export const trainAsset = defineAsset<TrainParams>({
  id: 'train',
  label: 'Train + rail',
  scaleNote: '1:48 (O scale) — 3 cm gauge, loco 15 cm',
  defaults: { seed: 2, radius: 34, straight: 30, wagons: 3, speed: 9, locoColor: '#1f3a5a', headlight: true },
  params: [
    { key: 'radius', label: 'Curve radius (cm)', kind: 'number', min: 20, max: 70, step: 1 },
    { key: 'straight', label: 'Straight (cm)', kind: 'number', min: 0, max: 80, step: 1 },
    { key: 'wagons', label: 'Wagons', kind: 'number', min: 0, max: 6, step: 1 },
    { key: 'speed', label: 'Speed (cm/s)', kind: 'number', min: 0, max: 40, step: 1 },
    { key: 'locoColor', label: 'Loco color', kind: 'color' },
    { key: 'headlight', label: 'Headlight', kind: 'boolean' },
  ],
  build({ params, rng, kit, inGallery }) {
    return buildTrain(kit, kit.root, rng, params, !inGallery);
  },
});
