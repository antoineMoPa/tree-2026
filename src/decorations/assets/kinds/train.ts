import * as THREE from 'three';
import {
  createBoxFactory, createCylinderFactory, createLatheFactory, createPrismGeometry, createSphereFactory, createStaticFactory,
  createSweptProfileGeometry,
} from '../geometry';
import { createGlowMaterial, createGlossyMaterial, getGlowPoolTexture, createMetalMaterial, createSurfaceMaterial } from '../materials';
import { combineReliefs, createNoiseRelief, createRingRelief, createRivetRelief, createWoodGrainRelief } from '../relief';
import type { PartKit } from '../parts';
import type { Rng } from '../rng';
import { defineAsset } from '../types';
import { addOrnament } from './ornaments';

type TrainParams = {
  seed: number; radius: number; straight: number; wagons: number; speed: number; locoColor: string; headlight: boolean;
};

const GAUGE = 3.0; // 1435 mm / 48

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
  const steel = createMetalMaterial('#9a9ea4', 0.35);
  for (const side of [-1, 1]) {
    const offset = railProfile.map((p) => new THREE.Vector2(p.x + (side * GAUGE) / 2, p.y + 0.35));
    kit.addPart(root, createStaticFactory(() => createSweptProfileGeometry(center, offset, true)),
      new THREE.MeshStandardMaterial({ color: '#9a9ea4', roughness: 0.35, metalness: 1, side: THREE.DoubleSide }), { name: 'rail' });
  }
  steel.dispose();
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

function addWheels(kit: PartKit, car: THREE.Object3D, xs: number[], radius: number, wheelMat: THREE.Material, spokes: boolean) {
  const wheels: THREE.Object3D[] = [];
  for (const x of xs) for (const side of [-1, 1]) {
    const w = kit.addPart(car, createCylinderFactory({ radiusTop: radius, radiusBottom: radius, height: 0.3, lowRadial: 12,
      relief: spokes ? createRivetRelief(radius * 0.5, 0.1, 0.03) : createRingRelief(0.1, 0.02) }), wheelMat,
    { name: 'wheel', position: [x, radius, side * (GAUGE / 2 + 0.05)], rotation: [Math.PI / 2, 0, 0] });
    wheels.push(w);
  }
  return wheels;
}

function buildLocomotive(kit: PartKit, rng: Rng, p: TrainParams, withLights: boolean) {
  const loco = new THREE.Group();
  const body = createGlossyMaterial(p.locoColor, 0.35);
  const black = createSurfaceMaterial('#1a1a1c', 0.5, 0.4);
  const brass = createMetalMaterial('#d4a94f', 0.3);
  const red = createSurfaceMaterial('#a0141e', 0.5);
  const panel = combineReliefs(createRivetRelief(0.45, 0.06, 0.02), createNoiseRelief(0.004, 10));
  kit.addPart(loco, createBoxFactory(13, 0.8, 3.4, panel), black, { name: 'chassis', position: [0, 1.6, 0] });
  kit.addPart(loco, createCylinderFactory({ radiusTop: 1.75, radiusBottom: 1.75, height: 8.5, lowRadial: 12,
    relief: combineReliefs(createRingRelief(2.1, 0.06, 6), createRivetRelief(0.5, 0.05, 0.02)) }), body,
  { name: 'boiler', position: [1.2, 3.8, 0], rotation: [0, 0, Math.PI / 2] });
  kit.addPart(loco, createCylinderFactory({ radiusTop: 1.85, radiusBottom: 1.85, height: 1.4, lowRadial: 12, relief: createRivetRelief(0.4, 0.06, 0.02) }),
    black, { name: 'smokebox', position: [5.9, 3.8, 0], rotation: [0, 0, Math.PI / 2] });
  kit.addPart(loco, createLatheFactory([new THREE.Vector2(0.6, 0), new THREE.Vector2(0.45, 0.6), new THREE.Vector2(0.55, 1.6),
    new THREE.Vector2(0.85, 2.2), new THREE.Vector2(0.7, 2.3), new THREE.Vector2(0.5, 2.3)], 10, createRingRelief(0.3, 0.02)), black,
  { name: 'chimney', position: [5.6, 5.3, 0] });
  kit.addPart(loco, createSphereFactory(0.8, 10, 6, createNoiseRelief(0.01, 5), Math.PI / 2), brass, { name: 'steam_dome', position: [2.2, 5.4, 0] });
  kit.addPart(loco, createCylinderFactory({ radiusTop: 0.3, radiusBottom: 0.35, height: 0.8, lowRadial: 8 }), brass, { name: 'whistle', position: [-0.6, 5.8, 0] });
  // Cab with lit windows.
  kit.addPart(loco, createBoxFactory(4, 4.4, 3.6, panel), body, { name: 'cab', position: [-4.4, 4.2, 0] });
  kit.addPart(loco, createBoxFactory(4.8, 0.3, 4.2, createRivetRelief(0.5, 0.05, 0.02)), black, { name: 'cab_roof', position: [-4.4, 6.5, 0] });
  const window = createGlowMaterial('#ffbe6b', 1.6);
  for (const side of [-1, 1]) {
    kit.addPart(loco, createBoxFactory(1.6, 1.3, 0.05), window, { name: 'cab_window', position: [-4.2, 5.1, side * 1.82], castShadow: false });
  }
  kit.addPart(loco, createStaticFactory(() => createPrismGeometry(3.4, 1.6, 1.6)), red,
    { name: 'cowcatcher', position: [7.3, 0.5, 0], rotation: [Math.PI / 2, 0, -Math.PI / 2] });
  kit.addPart(loco, createBoxFactory(0.6, 0.4, 3.6), red, { name: 'buffer_beam', position: [6.6, 1.6, 0] });
  const lampMat = createGlowMaterial('#fff1c8', p.headlight ? 4 : 0.2);
  kit.addPart(loco, createCylinderFactory({ radiusTop: 0.45, radiusBottom: 0.45, height: 0.6, lowRadial: 8 }), brass, { position: [6.8, 4.9, 0], rotation: [0, 0, Math.PI / 2] });
  kit.addPart(loco, createCylinderFactory({ radiusTop: 0.36, radiusBottom: 0.36, height: 0.05, lowRadial: 8 }), lampMat,
    { name: 'headlight', position: [7.12, 4.9, 0], rotation: [0, 0, Math.PI / 2], castShadow: false });
  if (p.headlight && withLights) {
    const spot = new THREE.SpotLight('#fff1c8', 400, 60, 0.45, 0.6, 2);
    spot.position.set(7.2, 4.9, 0);
    spot.target.position.set(30, 0, 0);
    loco.add(spot, spot.target);
  }
  const wheelMat = createSurfaceMaterial('#7a141c', 0.45, 0.3);
  const drivers = addWheels(kit, loco, [-1.6, 1.0, 3.6], 1.25, wheelMat, true);
  const pilots = addWheels(kit, loco, [5.8], 0.7, wheelMat, false);
  for (const side of [-1, 1]) {
    kit.addPart(loco, createBoxFactory(5.6, 0.22, 0.12), brass, { name: 'side_rod', position: [1, 1.25, side * (GAUGE / 2 + 0.3)] });
    kit.addPart(loco, createCylinderFactory({ radiusTop: 0.55, radiusBottom: 0.55, height: 2, lowRadial: 8, relief: createRingRelief(0.4, 0.02) }),
      black, { name: 'piston', position: [5.0, 2.0, side * 1.9], rotation: [0, 0, Math.PI / 2] });
  }
  void rng;
  return { loco, wheels: [...drivers, ...pilots], wheelRadius: 1.25, length: 15 };
}

function buildWagon(kit: PartKit, rng: Rng, kind: string) {
  const car = new THREE.Group();
  const color = rng.pick(['#7a2a20', '#1f4a2a', '#2c3e57', '#c9a24a', '#5a3a2c']);
  const body = createSurfaceMaterial(color, 0.6);
  const black = createSurfaceMaterial('#1a1a1c', 0.5, 0.4);
  const wood = createWoodGrainRelief('x', 0.03, rng.int(0, 99));
  kit.addPart(car, createBoxFactory(11, 0.6, 3.4, createRivetRelief(0.5, 0.05, 0.02)), black, { name: 'frame', position: [0, 1.5, 0] });
  if (kind === 'tender') {
    kit.addPart(car, createBoxFactory(8, 3, 3.6, createRivetRelief(0.45, 0.06, 0.02)), body, { name: 'tender', position: [0, 3.3, 0] });
    kit.addPart(car, createBoxFactory(7.2, 0.6, 3, createNoiseRelief(0.25, 1.5, 4, 4)), createSurfaceMaterial('#121212', 0.95),
      { name: 'coal', position: [0, 4.9, 0] });
  } else if (kind === 'gift gondola') {
    kit.addPart(car, createBoxFactory(10.6, 2.2, 3.6, wood), body, { name: 'gondola', position: [0, 2.9, 0] });
    for (let i = 0; i < 4; i++) {
      const s = rng.range(1.2, 2);
      kit.addPart(car, createBoxFactory(s, s, s, createNoiseRelief(0.02, 3)), createSurfaceMaterial(rng.pick(['#b3122e', '#1f5a34', '#c9a24a', '#e8e1d0']), 0.5),
        { name: 'cargo_gift', position: [-3.5 + i * 2.3, 3.6 + s / 2 - 0.4, rng.range(-0.4, 0.4)], rotation: [0, rng.range(-0.4, 0.4), 0] });
    }
  } else if (kind === 'ornament tanker') {
    kit.addPart(car, createCylinderFactory({ radiusTop: 1.6, radiusBottom: 1.6, height: 9.6, lowRadial: 12, relief: createRingRelief(3.2, 0.05, 6) }), body,
      { name: 'tank', position: [0, 3.6, 0], rotation: [0, 0, Math.PI / 2] });
    const ornament = addOrnament(kit, car, rng, { seed: 1, count: 1, diameter: 2.2, finish: 'glossy', pattern: 'band', palette: 'traditional' });
    ornament.position.set(0, 5.9, 0);
  } else if (kind === 'caboose') {
    kit.addPart(car, createBoxFactory(9, 3.6, 3.6, wood), createSurfaceMaterial('#a0141e', 0.6), { name: 'caboose', position: [0, 3.6, 0] });
    kit.addPart(car, createBoxFactory(3.4, 1.6, 3), createSurfaceMaterial('#a0141e', 0.6), { name: 'cupola', position: [0, 6.2, 0] });
    kit.addPart(car, createBoxFactory(10, 0.25, 4.2), black, { name: 'roof', position: [0, 5.5, 0] });
    const glow = createGlowMaterial('#ffbe6b', 1.8);
    for (const side of [-1, 1]) for (const x of [-2.5, 2.5]) {
      kit.addPart(car, createBoxFactory(1.2, 1.0, 0.05), glow, { name: 'window', position: [x, 4.2, side * 1.82], castShadow: false });
    }
  } else {
    kit.addPart(car, createBoxFactory(10.6, 4, 3.6, combineReliefs(wood, createRivetRelief(0.6, 0.04, 0.015))), body, { name: 'boxcar', position: [0, 3.8, 0] });
    kit.addPart(car, createBoxFactory(11, 0.25, 4), black, { name: 'roof', position: [0, 5.9, 0] });
    for (const side of [-1, 1]) kit.addPart(car, createBoxFactory(2.6, 3.2, 0.1, wood), createSurfaceMaterial('#3a2a20', 0.7), { name: 'door', position: [0, 3.7, side * 1.85] });
  }
  const wheels = addWheels(kit, car, [-3.6, -2.4, 2.4, 3.6], 0.7, createSurfaceMaterial('#2a2a2a', 0.4, 0.6), false);
  kit.addPart(car, createBoxFactory(0.8, 0.5, 0.6), black, { name: 'coupler', position: [5.8, 1.5, 0] });
  return { car, wheels, wheelRadius: 0.7, length: kind === 'tender' ? 9 : 12 };
}

export function buildTrain(kit: PartKit, root: THREE.Object3D, rng: Rng, p: TrainParams, withLights: boolean) {
  const path = createOvalTrackPath(p.radius, p.straight);
  addTrack(kit, root, path);
  const cars = [buildLocomotive(kit, rng, p, withLights), buildWagon(kit, rng, 'tender')];
  const kinds = ['boxcar', 'gift gondola', 'ornament tanker', 'boxcar'];
  for (let i = 0; i < p.wagons; i++) cars.push(buildWagon(kit, rng, i === p.wagons - 1 ? 'caboose' : rng.pick(kinds)));
  const offsets: number[] = [];
  let off = 0;
  for (const c of cars) { off += c.length / 2; offsets.push(off); off += c.length / 2 + 0.6; root.add('loco' in c ? c.loco : c.car); }

  // Soft blob under each car: the scene renders its shadow maps once, so moving cars can't use them.
  const blobMaterial = new THREE.MeshBasicMaterial({ map: getGlowPoolTexture(), color: '#000000', transparent: true, opacity: 0.55, depthWrite: false });
  for (const c of cars) {
    const blob = new THREE.Mesh(new THREE.PlaneGeometry(c.length * 1.15, 6), blobMaterial);
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = -0.4; // just above the ties, relative to the railhead
    blob.name = 'car_blob_shadow';
    blob.renderOrder = 1;
    ('loco' in c ? c.loco : c.car).add(blob);
  }

  let head = 0;
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  const place = (dt: number) => {
    head += p.speed * dt;
    cars.forEach((c, i) => {
      const s = head - offsets[i]!;
      const obj = 'loco' in c ? c.loco : c.car;
      path.pointAt(s + c.length * 0.32, a); path.pointAt(s - c.length * 0.32, b);
      obj.position.addVectors(a, b).multiplyScalar(0.5);
      obj.position.y = 0.8; // railhead height
      obj.rotation.y = Math.atan2(-(a.z - b.z), a.x - b.x);
      for (const w of c.wheels) w.rotation.y -= (p.speed * dt) / c.wheelRadius;
    });
  };
  place(0);
  return {
    animate: (_t: number, dt: number) => place(dt),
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
