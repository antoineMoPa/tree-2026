import * as THREE from 'three';
import {
  createBoxFactory, createCylinderFactory, createDeformedFactory, createSegmentedBoxFactory, createTorusFactory,
} from '../../geometry';
import { createGlowMaterial, createGlossyMaterial, createMetalMaterial, createSurfaceMaterial } from '../../materials';
import type { PartKit } from '../../parts';
import type { Rng } from '../../rng';
import { sampleFractalNoise } from '../../rng';
import type { HouseSurfaceLibrary } from '../../houseSurfaces/bakeHouseSurfaces';
import { addFirSwag, addFirWreath, addLittleFir, type ChristmasMaterials } from '../houseChristmas';
import { addBulbString, spaceBulbsAlong } from './trainDecor';
import { addFreightTruck, createDiscWheelsetGeometry } from './trainRunningGear';

/**
 * The cars behind the locomotive, O scale: a coal tender, a boxcar, a gondola full of presents and a caboose.
 * Wooden sides use the baked plank surface (planar cm UVs and vertex AO are applied by the caller).
 */

export type WagonKind = 'tender' | 'boxcar' | 'gift gondola' | 'caboose';

export interface WagonContext {
  kit: PartKit;
  rng: Rng;
  christmas: ChristmasMaterials;
  bulbs: THREE.Material;
  wheelMaterial: THREE.Material;
  surfaces: HouseSurfaceLibrary | null;
}

export interface BuiltCar {
  car: THREE.Group;
  wheels: THREE.Mesh[];
  wheelRadius: number;
  length: number;
}

const WHEEL_RADIUS = 0.7;
const DECK = 1.7;
const HALF_WIDTH = 1.7;
let discWheelset: THREE.BufferGeometry | null = null;

function createPlankMaterial(context: WagonContext, color: string): THREE.Material {
  return context.surfaces?.createSurfaceMaterial('planks', color, { seed: 3 }) ?? createSurfaceMaterial(color, 0.75);
}

const black = () => createSurfaceMaterial('#18181a', 0.55, 0.35);
const steel = () => createMetalMaterial('#9a9ea3', 0.35);

/** Underframe, end beams, trucks, couplers, corner steps: the same on every car. */
function addUnderframe(context: WagonContext, car: THREE.Object3D, length: number): THREE.Mesh[] {
  const { kit } = context;
  const frame = black();
  kit.addPart(car, createBoxFactory(length - 0.6, 0.35, 0.7), frame, { name: 'center_sill', position: [0, DECK - 0.4, 0] });
  for (const side of [-1, 1]) kit.addPart(car, createBoxFactory(length - 0.6, 0.3, 0.15), frame, { name: 'side_sill', position: [0, DECK - 0.2, side * HALF_WIDTH] });
  for (const end of [-1, 1]) {
    kit.addPart(car, createBoxFactory(0.25, 0.4, HALF_WIDTH * 2 + 0.1), frame, { name: 'end_beam', position: [end * (length / 2 - 0.3), DECK - 0.2, 0] });
    kit.addPart(car, createBoxFactory(0.7, 0.22, 0.3), frame, { name: 'coupler', position: [end * (length / 2 + 0.1), DECK - 0.45, 0] });
    kit.addPart(car, createBoxFactory(0.25, 0.3, 0.45), frame, { name: 'knuckle', position: [end * (length / 2 + 0.45), DECK - 0.45, 0] });
    for (const side of [-1, 1]) {
      kit.addPart(car, createBoxFactory(0.35, 0.05, 0.3), frame, { name: 'step', position: [end * (length / 2 - 0.55), DECK - 0.85, side * (HALF_WIDTH - 0.05)] });
    }
  }
  // Air reservoir and brake cylinder hang under the floor.
  kit.addPart(car, createCylinderFactory({ radiusTop: 0.28, radiusBottom: 0.28, height: 1.6, lowRadial: 10 }), frame,
    { name: 'reservoir', position: [0.6, DECK - 0.75, 0.5], rotation: [0, 0, Math.PI / 2] });
  discWheelset ??= createDiscWheelsetGeometry(WHEEL_RADIUS);
  return [-1, 1].flatMap((end) => addFreightTruck(kit, car, end * (length / 2 - 2.2), discWheelset!, context.wheelMaterial, frame, WHEEL_RADIUS));
}

/** A ladder of side rails and rungs on a face at `z`, from y0 to y1. */
function addLadder(kit: PartKit, car: THREE.Object3D, x: number, z: number, y0: number, y1: number, material: THREE.Material) {
  for (const dx of [-0.25, 0.25]) kit.addPart(car, createBoxFactory(0.05, y1 - y0, 0.05), material, { name: 'ladder', position: [x + dx, (y0 + y1) / 2, z] });
  for (let y = y0 + 0.2; y < y1; y += 0.4) kit.addPart(car, createBoxFactory(0.5, 0.04, 0.04), material, { name: 'rung', position: [x, y, z] });
}

function addBrakeWheel(kit: PartKit, car: THREE.Object3D, x: number, y: number, material: THREE.Material) {
  kit.addPart(car, createCylinderFactory({ radiusTop: 0.04, radiusBottom: 0.04, height: y - DECK, lowRadial: 6 }), material, { position: [x, (y + DECK) / 2, -0.8] });
  kit.addPart(car, createTorusFactory(0.32, 0.04, 6, 14), material, { name: 'brake_wheel', position: [x, y, -0.8], rotation: [Math.PI / 2, 0, 0] });
}

function buildTender(context: WagonContext): BuiltCar {
  const { kit, rng, christmas } = context;
  const car = new THREE.Group();
  const length = 9;
  const body = createGlossyMaterial('#141517', 0.4, { clearcoat: 0.6, clearcoatRoughness: 0.25 });
  const top = 4.3;
  kit.addPart(car, createSegmentedBoxFactory(7.8, top - DECK, HALF_WIDTH * 2, 0.6), body, { name: 'tender_tank', position: [0, (top + DECK) / 2, 0] });
  // Coal boards flare out along the top; a white stripe runs along the tank like the loco's running boards.
  for (const side of [-1, 1]) {
    kit.addPart(car, createBoxFactory(5.4, 0.6, 0.08), body, { name: 'coal_board', position: [1.0, top + 0.28, side * (HALF_WIDTH + 0.08)], rotation: [side * 0.3, 0, 0] });
    kit.addPart(car, createBoxFactory(7.8, 0.08, 0.04), createSurfaceMaterial('#e8e4dc', 0.5), { name: 'stripe', position: [0, DECK + 0.35, side * (HALF_WIDTH + 0.02)] });
  }
  kit.addPart(car, createBoxFactory(0.08, 0.6, HALF_WIDTH * 2), body, { name: 'coal_board', position: [3.7, top + 0.28, 0] });
  // Coal heaped high in the middle, lumpy.
  kit.addPart(car, createDeformedFactory(createSegmentedBoxFactory(5.2, 0.4, 3.2, 0.25), (v) => {
    if (v.y <= 0) return;
    const heap = 0.9 * Math.cos((v.x / 5.2) * Math.PI) * Math.cos((v.z / 3.2) * Math.PI * 0.9);
    v.y += Math.max(0, heap) + 0.18 * sampleFractalNoise(v.x * 2.5, 0, v.z * 2.5, 2, 7);
  }), createSurfaceMaterial('#0d0d0e', 0.55, 0.2, { flatShading: true }), { name: 'coal', position: [1.0, top - 0.1, 0] });
  // Rear deck: water hatch, tool box, ladder, back-up lamp.
  kit.addPart(car, createCylinderFactory({ radiusTop: 0.55, radiusBottom: 0.6, height: 0.3, lowRadial: 16 }), body, { name: 'water_hatch', position: [-2.6, top + 0.15, 0] });
  kit.addPart(car, createBoxFactory(0.6, 0.45, 2.2), body, { name: 'tool_box', position: [-1.4, top + 0.22, 0] });
  addLadder(kit, car, -3.92, 0.9, DECK, top, steel());
  addLadder(kit, car, -3.92, -0.9, DECK, top, steel());
  kit.addPart(car, createBoxFactory(0.1, 0.3, 0.3), createGlowMaterial('#ffe2a8', 2.5), { name: 'backup_lamp', position: [-3.95, top - 0.3, 0], castShadow: false });
  // Christmas: a little fir and a present riding on the coal, lights along the coal boards.
  const fir = new THREE.Group();
  fir.position.set(1.4, top + 0.6, 0);
  car.add(fir);
  addLittleFir(kit, fir, rng, christmas, 2.2);
  addGift(kit, car, rng, christmas, new THREE.Vector3(-0.2, top + 0.35, 0.6), 0.8, '#b3122e', '#f2d36b');
  const spots = [-1, 1].flatMap((side) => spaceBulbsAlong(new THREE.Vector3(-1.6, top + 0.62, side * 1.95), new THREE.Vector3(3.6, top + 0.62, side * 1.95), 9, 0.12));
  addBulbString(kit, car, spots, context.bulbs);
  const wheels = addUnderframe(context, car, length);
  return { car, wheels, wheelRadius: WHEEL_RADIUS, length };
}

/** A wrapped present: box, ribbon both ways, a bow of two loops. Sits on y = position.y. */
function addGift(kit: PartKit, car: THREE.Object3D, rng: Rng, christmas: ChristmasMaterials, position: THREE.Vector3, size: number, paper: string, ribbon: string) {
  const gift = new THREE.Group();
  gift.position.copy(position);
  gift.rotation.y = rng.range(-0.5, 0.5);
  car.add(gift);
  const h = size * rng.range(0.7, 1.1);
  kit.addPart(gift, createBoxFactory(size, h, size), createSurfaceMaterial(paper, 0.55), { name: 'gift', position: [0, h / 2, 0] });
  const band = createGlossyMaterial(ribbon, 0.3);
  kit.addPart(gift, createBoxFactory(size + 0.03, h + 0.03, size * 0.16), band, { name: 'gift_ribbon', position: [0, h / 2, 0] });
  kit.addPart(gift, createBoxFactory(size * 0.16, h + 0.03, size + 0.03), band, { name: 'gift_ribbon', position: [0, h / 2, 0] });
  for (const side of [-1, 1]) {
    kit.addPart(gift, createTorusFactory(size * 0.14, size * 0.05, 4, 8), band,
      { name: 'gift_bow', position: [side * size * 0.12, h + size * 0.1, 0], rotation: [0, 0, side * 0.5] });
  }
  void christmas;
}

function buildBoxcar(context: WagonContext): BuiltCar {
  const { kit, rng, christmas } = context;
  const car = new THREE.Group();
  const length = 12, bodyLength = 10.8, top = 5.4;
  const planks = createPlankMaterial(context, '#7a2a20');
  kit.addPart(car, createSegmentedBoxFactory(bodyLength, top - DECK, HALF_WIDTH * 2, 0.6), planks, { name: 'boxcar_body', position: [0, (top + DECK) / 2, 0] });
  const frame = black();
  // Corner posts, a pitched roof with a plank walkway, a sliding door on rails.
  for (const end of [-1, 1]) for (const side of [-1, 1]) {
    kit.addPart(car, createBoxFactory(0.18, top - DECK, 0.18), frame, { name: 'corner_post', position: [end * bodyLength / 2, (top + DECK) / 2, side * HALF_WIDTH] });
  }
  for (const side of [-1, 1]) {
    kit.addPart(car, createBoxFactory(bodyLength + 0.3, 0.1, HALF_WIDTH + 0.25), frame,
      { name: 'roof', position: [0, top + 0.18, side * (HALF_WIDTH + 0.25) / 2], rotation: [side * 0.18, 0, 0] });
  }
  kit.addPart(car, createBoxFactory(bodyLength, 0.06, 0.55), createPlankMaterial(context, '#4a3426'), { name: 'walkway', position: [0, top + 0.38, 0] });
  const doorWood = createPlankMaterial(context, '#5e2018');
  for (const side of [-1, 1]) {
    const z = side * (HALF_WIDTH + 0.06);
    kit.addPart(car, createBoxFactory(2.8, 3.1, 0.1), doorWood, { name: 'door', position: [0.6, DECK + 1.75, z] });
    for (const dy of [-1.55, 1.55]) kit.addPart(car, createBoxFactory(2.95, 0.12, 0.14), frame, { name: 'door_frame', position: [0.6, DECK + 1.75 + dy, z + side * 0.03] });
    kit.addPart(car, createBoxFactory(6, 0.08, 0.1), frame, { name: 'door_rail', position: [0.6, top - 0.15, z + side * 0.04] });
    kit.addPart(car, createBoxFactory(0.12, 0.5, 0.06), steel(), { name: 'door_latch', position: [-0.7, DECK + 1.6, z + side * 0.06] });
    addLadder(kit, car, bodyLength / 2 - 0.5, z + side * 0.05, DECK, top - 0.2, steel());
    // Christmas: a wreath on each door, a fir swag along the eave with lights.
    const wreathHolder = new THREE.Group();
    wreathHolder.position.set(0.6, DECK + 2.1, z + side * 0.08);
    wreathHolder.rotation.y = side > 0 ? 0 : Math.PI;
    car.add(wreathHolder);
    addFirWreath(kit, wreathHolder, rng, christmas, 0.5);
    const swag = new THREE.Group();
    swag.rotation.y = side > 0 ? 0 : Math.PI;
    swag.updateMatrix();
    car.add(swag);
    const spots: THREE.Vector3[] = [];
    addFirSwag(kit, swag, rng, christmas, new THREE.Vector3(-bodyLength / 2 + 0.3, top - 0.1, HALF_WIDTH + 0.08), new THREE.Vector3(bodyLength / 2 - 0.3, top - 0.1, HALF_WIDTH + 0.08), 0.45, spots);
    addBulbString(kit, car, spots.map((spot) => spot.applyMatrix4(swag.matrix)), context.bulbs, 0.07, side > 0 ? 0 : 2);
  }
  addBrakeWheel(kit, car, bodyLength / 2 + 0.15, top - 0.4, frame);
  const wheels = addUnderframe(context, car, length);
  return { car, wheels, wheelRadius: WHEEL_RADIUS, length };
}

function buildGiftGondola(context: WagonContext): BuiltCar {
  const { kit, rng, christmas } = context;
  const car = new THREE.Group();
  const length = 12, bodyLength = 10.8, wallTop = DECK + 1.3;
  const planks = createPlankMaterial(context, '#24502f');
  kit.addPart(car, createBoxFactory(bodyLength, 0.15, HALF_WIDTH * 2), planks, { name: 'floor', position: [0, DECK + 0.07, 0] });
  for (const side of [-1, 1]) kit.addPart(car, createSegmentedBoxFactory(bodyLength, 1.3, 0.12, 0.5), planks, { name: 'gondola_side', position: [0, DECK + 0.65, side * HALF_WIDTH] });
  for (const end of [-1, 1]) kit.addPart(car, createSegmentedBoxFactory(0.12, 1.3, HALF_WIDTH * 2, 0.5), planks, { name: 'gondola_end', position: [end * bodyLength / 2, DECK + 0.65, 0] });
  const frame = black();
  for (const side of [-1, 1]) {
    for (let i = 0; i <= 8; i++) {
      kit.addPart(car, createBoxFactory(0.14, 1.4, 0.1), frame, { name: 'stake', position: [-bodyLength / 2 + (i / 8) * bodyLength, DECK + 0.65, side * (HALF_WIDTH + 0.1)] });
    }
    kit.addPart(car, createBoxFactory(bodyLength + 0.2, 0.1, 0.2), frame, { name: 'top_rail', position: [0, wallTop, side * HALF_WIDTH] });
  }
  // The load: presents of all sizes around a little lit fir.
  const papers = [['#b3122e', '#f2d36b'], ['#1f5a34', '#e8e1d0'], ['#e8e1d0', '#b3122e'], ['#2c3e75', '#d9d9e0'], ['#c9a24a', '#8a1020'], ['#7a1f5c', '#f2d36b']] as const;
  const spots: Array<[number, number, number]> = [[-4.0, -0.6, 1.3], [-3.6, 0.7, 1.0], [-2.2, 0.0, 1.5], [2.0, -0.5, 1.4], [3.3, 0.6, 1.1], [4.1, -0.5, 0.9]];
  spots.forEach(([x, z, size], i) => {
    const [paper, ribbon] = papers[i % papers.length]!;
    addGift(kit, car, rng, christmas, new THREE.Vector3(x, DECK + 0.15, z), size, paper, ribbon);
  });
  const fir = new THREE.Group();
  fir.position.set(0, DECK + 0.15, 0);
  car.add(fir);
  addLittleFir(kit, fir, rng, christmas, 3.0);
  // Lights wound around the fir.
  const wound = Array.from({ length: 14 }, (_, i) => {
    const t = i / 13, a = t * Math.PI * 5;
    const r = 1.0 * (1 - t) + 0.25;
    return new THREE.Vector3(Math.cos(a) * r, DECK + 0.15 + 0.6 + t * 1.9, Math.sin(a) * r);
  });
  addBulbString(kit, car, [...wound, ...[-1, 1].flatMap((side) => spaceBulbsAlong(new THREE.Vector3(-5.2, wallTop + 0.1, side * 1.78), new THREE.Vector3(5.2, wallTop + 0.1, side * 1.78), 12, 0.15))],
    context.bulbs, 0.06);
  const wheels = addUnderframe(context, car, length);
  return { car, wheels, wheelRadius: WHEEL_RADIUS, length };
}

function buildCaboose(context: WagonContext): BuiltCar {
  const { kit, rng, christmas } = context;
  const car = new THREE.Group();
  const length = 12, bodyLength = 8.2, top = 5.2;
  const red = createPlankMaterial(context, '#9e1b1b');
  const frame = black();
  const roomView = context.surfaces?.readWindowRoomTexture() ?? null;
  const pane = createGlowMaterial('#ffb35c', 1.8, { color: '#1a1410', emissiveMap: roomView });
  kit.addPart(car, createSegmentedBoxFactory(bodyLength, top - DECK, HALF_WIDTH * 2, 0.6), red, { name: 'caboose_body', position: [0, (top + DECK) / 2, 0] });
  kit.addPart(car, createBoxFactory(length - 0.4, 0.15, HALF_WIDTH * 2 + 0.2), createPlankMaterial(context, '#4a3426'), { name: 'platform_deck', position: [0, DECK + 0.07, 0] });
  // Roof with overhang and walkway, cupola with its own roof, stovepipe.
  kit.addPart(car, createBoxFactory(bodyLength + 0.6, 0.14, HALF_WIDTH * 2 + 0.5), frame, { name: 'roof', position: [0, top + 0.07, 0] });
  kit.addPart(car, createSegmentedBoxFactory(3.0, 1.5, HALF_WIDTH * 2 - 0.5, 0.5), red, { name: 'cupola', position: [0, top + 0.85, 0] });
  kit.addPart(car, createBoxFactory(3.5, 0.12, HALF_WIDTH * 2), frame, { name: 'cupola_roof', position: [0, top + 1.66, 0] });
  kit.addPart(car, createCylinderFactory({ radiusTop: 0.12, radiusBottom: 0.12, height: 1.3, lowRadial: 10 }), frame, { name: 'stovepipe', position: [-2.6, top + 0.7, 0.6] });
  kit.addPart(car, createCylinderFactory({ radiusTop: 0.22, radiusBottom: 0.15, height: 0.18, lowRadial: 10 }), frame, { name: 'stovepipe_cap', position: [-2.6, top + 1.4, 0.6] });
  for (const side of [-1, 1]) {
    const z = side * (HALF_WIDTH + 0.03);
    for (const x of [-2.4, 2.4]) {
      kit.addPart(car, createBoxFactory(1.1, 1.0, 0.05), pane, { name: 'caboose_window', position: [x, DECK + 2.3, z], castShadow: false });
      kit.addPart(car, createBoxFactory(1.3, 0.1, 0.12), frame, { name: 'window_frame', position: [x, DECK + 1.75, z] });
      kit.addPart(car, createBoxFactory(1.3, 0.1, 0.12), frame, { name: 'window_frame', position: [x, DECK + 2.85, z] });
    }
    kit.addPart(car, createBoxFactory(0.9, 0.7, 0.05), pane, { name: 'cupola_window', position: [0, top + 0.9, side * (HALF_WIDTH - 0.22)], castShadow: false });
  }
  // End platforms: railings, end doors, steps; red marker lamps at the back.
  for (const end of [-1, 1]) {
    const x = end * (bodyLength / 2 + 1.0);
    kit.addPart(car, createBoxFactory(0.06, 1.2, HALF_WIDTH * 2), steel(), { name: 'railing', position: [x + end * 0.6, DECK + 0.7, 0], scale: [1, 1, 1] });
    kit.addPart(car, createBoxFactory(0.08, 0.08, HALF_WIDTH * 2 + 0.1), frame, { name: 'railing_top', position: [x + end * 0.6, DECK + 1.3, 0] });
    for (const side of [-1, 1]) {
      kit.addPart(car, createBoxFactory(1.4, 0.06, 0.06), frame, { name: 'railing_side', position: [x, DECK + 1.3, side * HALF_WIDTH] });
      kit.addPart(car, createBoxFactory(0.06, 1.3, 0.06), frame, { name: 'railing_post', position: [x + end * 0.6, DECK + 0.65, side * HALF_WIDTH] });
    }
    kit.addPart(car, createBoxFactory(0.1, 2.9, 1.3), createPlankMaterial(context, '#5e1414'), { name: 'end_door', position: [end * (bodyLength / 2 + 0.03), DECK + 1.55, 0] });
    kit.addPart(car, createBoxFactory(0.12, 0.7, 0.8), pane, { name: 'end_door_window', position: [end * (bodyLength / 2 + 0.06), DECK + 2.3, 0], castShadow: false });
  }
  for (const side of [-1, 1]) {
    kit.addPart(car, createBoxFactory(0.25, 0.3, 0.25), frame, { name: 'marker_lamp', position: [-bodyLength / 2 - 0.1, top - 0.4, side * (HALF_WIDTH + 0.15)] });
    kit.addPart(car, createBoxFactory(0.08, 0.18, 0.18), createGlowMaterial('#ff2a1a', 3), { name: 'marker_lens', position: [-bodyLength / 2 - 0.25, top - 0.4, side * (HALF_WIDTH + 0.15)], castShadow: false });
  }
  // Christmas: a wreath on the rear door, lights along every eave.
  const wreath = new THREE.Group();
  wreath.position.set(-bodyLength / 2 - 0.15, DECK + 1.35, 0);
  wreath.rotation.y = -Math.PI / 2;
  car.add(wreath);
  addFirWreath(kit, wreath, rng, christmas, 0.42);
  const bulbs = [-1, 1].flatMap((side) => [
    ...spaceBulbsAlong(new THREE.Vector3(-bodyLength / 2 - 0.2, top - 0.12, side * (HALF_WIDTH + 0.27)), new THREE.Vector3(bodyLength / 2 + 0.2, top - 0.12, side * (HALF_WIDTH + 0.27)), 14, 0.1),
    ...spaceBulbsAlong(new THREE.Vector3(-1.7, top + 1.52, side * (HALF_WIDTH + 0.02)), new THREE.Vector3(1.7, top + 1.52, side * (HALF_WIDTH + 0.02)), 6, 0.05),
  ]);
  addBulbString(kit, car, bulbs, context.bulbs);
  const wheels = addUnderframe(context, car, length);
  return { car, wheels, wheelRadius: WHEEL_RADIUS, length };
}

export function buildWagon(context: WagonContext, kind: WagonKind): BuiltCar {
  if (kind === 'tender') return buildTender(context);
  if (kind === 'boxcar') return buildBoxcar(context);
  if (kind === 'gift gondola') return buildGiftGondola(context);
  return buildCaboose(context);
}
