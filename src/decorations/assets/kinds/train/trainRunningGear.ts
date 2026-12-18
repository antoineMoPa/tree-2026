import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createBoxFactory, createCylinderFactory, createStaticFactory } from '../../geometry';
import type { PartKit } from '../../parts';

/**
 * Wheels, trucks and the locomotive's rods. A wheelset (two wheels and their axle) is one mesh
 * that turns about its own z axis, painted with vertex colors (bright tires, black centers),
 * so a whole train's wheels cost one draw per axle. Units: cm; x forward, y up, z across.
 */

export const GAUGE = 3.0; // 1435 mm / 48
const TIRE = new THREE.Color('#b8bbbf');
const CENTER = new THREE.Color('#141416');

export function createWheelsetMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.75 });
}

function paintGeometry(g: THREE.BufferGeometry, color: THREE.Color): THREE.BufferGeometry {
  const count = g.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colors.set([color.r, color.g, color.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.clearGroups();
  return g;
}

/** A tire ring around y: inner radius ri, outer r, width w, with a flange on the -y (inner) side. */
function createTireGeometry(r: number, ri: number, w: number): THREE.BufferGeometry {
  const flange = r * 1.09;
  const profile = [
    new THREE.Vector2(ri, w / 2), new THREE.Vector2(r, w / 2), new THREE.Vector2(r, -w * 0.25),
    new THREE.Vector2(flange, -w * 0.32), new THREE.Vector2(flange, -w / 2), new THREE.Vector2(ri, -w / 2), new THREE.Vector2(ri, w / 2),
  ];
  return new THREE.LatheGeometry(profile, 24);
}

export interface SpokedWheelOptions {
  radius: number;
  spokes: number;
  /** Crank pin radius and angle per side (rad, in the wheel's xy plane); null for an unpowered wheel. */
  crank: { radius: number; angles: readonly [number, number] } | null;
}

/** One wheel in its own frame (axis y, +y facing out of the train), side −1 or +1. */
function createSpokedWheelGeometry(o: SpokedWheelOptions, side: -1 | 1): THREE.BufferGeometry {
  const r = o.radius, ri = r * 0.84, w = 0.3;
  const parts: THREE.BufferGeometry[] = [paintGeometry(createTireGeometry(r, ri, w), TIRE)];
  const center: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(r * 0.22, r * 0.24, w * 1.1, 12)];
  const spokeLength = ri - r * 0.18;
  for (let i = 0; i < o.spokes; i++) {
    const spoke = new THREE.BoxGeometry(spokeLength, w * 0.45, r * 0.085);
    spoke.translate(r * 0.18 + spokeLength / 2, 0, 0).rotateY((i / o.spokes) * Math.PI * 2);
    center.push(spoke);
  }
  if (o.crank) {
    const angle = o.crank.angles[side < 0 ? 0 : 1];
    // In this frame the wheel plane is xz. Turned onto the axle (see createWheelsetGeometry),
    // (x, z) lands on (x, −z) on the right side and on (x, z) on the left one.
    const at = (a: number, radius: number) => [Math.cos(a) * radius, -side * Math.sin(a) * radius] as const;
    const counterweight = new THREE.CylinderGeometry(ri * 0.97, ri * 0.97, w * 0.6, 10, 1, false, 0, Math.PI * 0.6);
    // CylinderGeometry's theta runs from +z toward +x: center the sector opposite the crank.
    const [cx, cz] = at(angle + Math.PI, 1);
    counterweight.rotateY(Math.atan2(cx, cz) - Math.PI * 0.3);
    center.push(counterweight);
    const [px, pz] = at(angle, o.crank.radius);
    const pin = new THREE.CylinderGeometry(r * 0.09, r * 0.09, w * 2.2, 8);
    pin.translate(px, w * 0.6, pz);
    const boss = new THREE.CylinderGeometry(r * 0.17, r * 0.17, w * 1.2, 10);
    boss.translate(px, w * 0.1, pz);
    center.push(pin, boss);
  }
  parts.push(...center.map((g) => paintGeometry(g, CENTER)));
  return mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)))!;
}

/** A pair of wheels on an axle, axis along z, centered on the origin. */
export function createWheelsetGeometry(wheel: (side: -1 | 1) => THREE.BufferGeometry, radius: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1] as const) {
    const g = wheel(side);
    // The wheel's outer face (+y) turns to face out of the train: +z on the right, −z on the left.
    if (side < 0) g.rotateX(Math.PI);
    g.rotateX(Math.PI / 2);
    g.translate(0, 0, side * (GAUGE / 2 + 0.05));
    parts.push(g);
  }
  parts.push(paintGeometry(new THREE.CylinderGeometry(radius * 0.12, radius * 0.12, GAUGE, 6).rotateX(Math.PI / 2).toNonIndexed(), CENTER));
  return mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)))!;
}

export function createSpokedWheelsetGeometry(o: SpokedWheelOptions): THREE.BufferGeometry {
  return createWheelsetGeometry((side) => createSpokedWheelGeometry(o, side), o.radius);
}

/** A stamped freight wheel: dished disc with a flange. */
export function createDiscWheelsetGeometry(radius: number): THREE.BufferGeometry {
  return createWheelsetGeometry(() => {
    const r = radius, w = 0.28;
    const tire = paintGeometry(createTireGeometry(r, r * 0.8, w), TIRE);
    const disc = paintGeometry(new THREE.LatheGeometry([
      new THREE.Vector2(r * 0.15, w * 0.6), new THREE.Vector2(r * 0.3, w * 0.55), new THREE.Vector2(r * 0.55, w * 0.1),
      new THREE.Vector2(r * 0.82, w * 0.2), new THREE.Vector2(r * 0.82, -w * 0.2), new THREE.Vector2(r * 0.15, -w * 0.3),
    ], 16), CENTER);
    return mergeGeometries([tire.toNonIndexed(), disc.toNonIndexed()])!;
  }, radius);
}

/** Adds a wheelset mesh at (x, radius) and returns it; the train turns it about z as it rolls. */
export function addWheelset(kit: PartKit, car: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, x: number, radius: number): THREE.Mesh {
  return kit.addPart(car, createStaticFactory(() => geometry), material, { name: 'wheel', position: [x, radius, 0], castShadow: false });
}

/** A freight truck: two disc wheelsets and cast side frames with journal boxes and springs. Returns the wheelsets. */
export function addFreightTruck(kit: PartKit, car: THREE.Object3D, x: number, wheelset: THREE.BufferGeometry,
  wheelMaterial: THREE.Material, frame: THREE.Material, radius = 0.7): THREE.Mesh[] {
  const axle = 0.65;
  for (const side of [-1, 1]) {
    const z = side * (GAUGE / 2 + 0.38);
    kit.addPart(car, createBoxFactory(2.7, 0.22, 0.14), frame, { name: 'truck_frame', position: [x, radius + 0.25, z] });
    kit.addPart(car, createBoxFactory(1.2, 0.18, 0.14), frame, { name: 'truck_frame', position: [x, radius - 0.12, z], rotation: [0, 0, 0] });
    for (const ax of [-1, 1]) {
      kit.addPart(car, createBoxFactory(0.42, 0.42, 0.2), frame, { name: 'journal_box', position: [x + ax * axle, radius, z + side * 0.03] });
      kit.addPart(car, createBoxFactory(0.65, 0.1, 0.14), frame, { position: [x + ax * 0.45, radius + 0.06, z], rotation: [0, 0, ax * 0.55] });
    }
    for (const sx of [-0.18, 0.18]) {
      kit.addPart(car, createCylinderFactory({ radiusTop: 0.08, radiusBottom: 0.08, height: 0.3, lowRadial: 6 }), wheelMaterial,
        { name: 'spring', position: [x + sx, radius + 0.03, z] });
    }
  }
  kit.addPart(car, createBoxFactory(0.5, 0.3, GAUGE + 0.6), frame, { name: 'bolster', position: [x, radius + 0.35, 0] });
  return [-1, 1].map((ax) => addWheelset(kit, car, wheelset, wheelMaterial, x + ax * axle, radius));
}

export interface RodLinkage {
  /** Places the rods for a wheel turn of `angle` (rad, the wheels' rotation.z). */
  update(angle: number): void;
  meshes: THREE.Mesh[];
}

/**
 * Coupling rod over the drivers, main rod from the crosshead to the main driver's pin, piston rod into the cylinder.
 * Each side's pins sit at that side's crank angle; the rods follow the pins every frame.
 */
export function addRodLinkage(kit: PartKit, loco: THREE.Object3D, o: {
  driverXs: readonly number[]; mainDriverX: number; axleY: number; crankRadius: number; crankAngles: readonly [number, number];
  mainRodLength: number; cylinderX: number; rodMaterial: THREE.Material;
}): RodLinkage {
  const sides = [-1, 1] as const;
  const span = Math.max(...o.driverXs) - Math.min(...o.driverXs);
  const centerX = (Math.max(...o.driverXs) + Math.min(...o.driverXs)) / 2;
  const meshes: THREE.Mesh[] = [];
  const rods = sides.map((side) => {
    const z = side * (GAUGE / 2 + 0.05 + 0.32);
    const coupling = kit.addPart(loco, createBoxFactory(span + 0.4, 0.2, 0.08), o.rodMaterial, { name: 'side_rod', castShadow: false });
    const main = kit.addPart(loco, createBoxFactory(o.mainRodLength, 0.24, 0.08), o.rodMaterial, { name: 'main_rod', castShadow: false });
    const piston = kit.addPart(loco, createBoxFactory(1.4, 0.1, 0.1), o.rodMaterial, { name: 'piston_rod', castShadow: false });
    meshes.push(coupling, main, piston);
    return { side, z, coupling, main, piston };
  });
  const update = (angle: number) => {
    for (const rod of rods) {
      const a = o.crankAngles[rod.side < 0 ? 0 : 1] + angle;
      const dx = Math.cos(a) * o.crankRadius, dy = Math.sin(a) * o.crankRadius;
      rod.coupling.position.set(centerX + dx, o.axleY + dy, rod.z);
      const pin = new THREE.Vector2(o.mainDriverX + dx, o.axleY + dy);
      const crossheadX = pin.x + Math.sqrt(o.mainRodLength ** 2 - dy * dy);
      rod.main.position.set((pin.x + crossheadX) / 2, (pin.y + o.axleY) / 2, rod.z + rod.side * 0.1);
      rod.main.rotation.z = Math.atan2(o.axleY - pin.y, crossheadX - pin.x);
      rod.piston.position.set(Math.min(crossheadX + 0.7, o.cylinderX), o.axleY, rod.z + rod.side * 0.1);
    }
  };
  update(0);
  return { update, meshes };
}
