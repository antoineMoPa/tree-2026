import * as THREE from 'three';
import { createBoxFactory, createCylinderFactory, createLatheFactory } from '../../geometry';
import { createGlowMaterial, createGlossyMaterial, createMetalMaterial, createSurfaceMaterial } from '../../materials';
import type { PartKit } from '../../parts';
import type { Rng } from '../../rng';
import { addFirSwag, addFirWreath, type ChristmasMaterials } from '../houseChristmas';
import { addBulbString, spaceBulbsAlong } from './trainDecor';
import {
  addRodLinkage, addWheelset, createSpokedWheelsetGeometry, type RodLinkage,
} from './trainRunningGear';

/**
 * A black 2-6-2 steam locomotive in O scale (1:48), dressed for Christmas: wreath on the smokebox door,
 * fir garlands along the boiler handrails, lights along the cab roof. Units: cm; x forward, y up from the railhead.
 */

const DRIVER_RADIUS = 1.2;
const DRIVER_XS = [-2.4, 0.2, 2.8] as const;
const CRANK_RADIUS = 0.45;
/** Right side leads the left by a quarter turn, as on the real thing. */
const CRANK_ANGLES = [Math.PI / 2, 0] as const;
const BOILER = { y: 3.5, radius: 1.45, from: -2.6, to: 4.6 } as const;
const SMOKEBOX = { x: 5.3, radius: 1.55, length: 1.4 } as const;
const CYLINDER_X = 5.3;

export interface LocoMaterials {
  black: THREE.Material;
  graphite: THREE.Material;
  brass: THREE.Material;
  red: THREE.Material;
  white: THREE.Material;
  steel: THREE.Material;
  cabGlow: THREE.Material;
  fireGlow: THREE.Material;
  headlamp: THREE.Material;
}

export function createLocoMaterials(headlight: boolean): LocoMaterials {
  return {
    black: createGlossyMaterial('#141517', 0.38, { clearcoat: 0.7, clearcoatRoughness: 0.22 }),
    graphite: createSurfaceMaterial('#2c2c2f', 0.7, 0.35),
    brass: createMetalMaterial('#d4a94f', 0.3),
    red: createSurfaceMaterial('#a0141e', 0.5),
    white: createSurfaceMaterial('#e8e4dc', 0.5),
    steel: createMetalMaterial('#c4c8cc', 0.28),
    cabGlow: createGlowMaterial('#ff9a3c', 0.45),
    fireGlow: createGlowMaterial('#ff6a1e', 3),
    headlamp: createGlowMaterial('#fff1c8', headlight ? 4 : 0.2),
  };
}

/** Rotates a y-axis part to lie along x. */
const ALONG_X: readonly [number, number, number] = [0, 0, -Math.PI / 2];

function addBoiler(kit: PartKit, loco: THREE.Object3D, m: LocoMaterials) {
  const length = BOILER.to - BOILER.from, mid = (BOILER.to + BOILER.from) / 2;
  kit.addPart(loco, createCylinderFactory({ radiusTop: BOILER.radius, radiusBottom: BOILER.radius, height: length, lowRadial: 28 }), m.black,
    { name: 'boiler', position: [mid, BOILER.y, 0], rotation: ALONG_X });
  for (const x of [-1.6, 0.6, 2.6, 4.4]) {
    kit.addPart(loco, createCylinderFactory({ radiusTop: BOILER.radius + 0.03, radiusBottom: BOILER.radius + 0.03, height: 0.1, lowRadial: 28 }), m.steel,
      { name: 'boiler_band', position: [x, BOILER.y, 0], rotation: ALONG_X });
  }
  // Smokebox, its door with hinge straps and dart, and the saddle under it.
  kit.addPart(loco, createCylinderFactory({ radiusTop: SMOKEBOX.radius, radiusBottom: SMOKEBOX.radius, height: SMOKEBOX.length, lowRadial: 28 }), m.graphite,
    { name: 'smokebox', position: [SMOKEBOX.x, BOILER.y, 0], rotation: ALONG_X });
  const doorX = SMOKEBOX.x + SMOKEBOX.length / 2;
  kit.addPart(loco, createCylinderFactory({ radiusTop: SMOKEBOX.radius * 0.86, radiusBottom: SMOKEBOX.radius * 0.9, height: 0.16, lowRadial: 28 }), m.graphite,
    { name: 'smokebox_door', position: [doorX + 0.08, BOILER.y, 0], rotation: ALONG_X });
  for (const dy of [-0.55, 0.55]) {
    kit.addPart(loco, createBoxFactory(0.05, 0.1, SMOKEBOX.radius * 1.5), m.steel, { name: 'hinge', position: [doorX + 0.18, BOILER.y + dy, -0.2] });
  }
  kit.addPart(loco, createCylinderFactory({ radiusTop: 0.08, radiusBottom: 0.12, height: 0.3, lowRadial: 8 }), m.steel,
    { name: 'dart', position: [doorX + 0.3, BOILER.y, 0], rotation: ALONG_X });
  kit.addPart(loco, createBoxFactory(1.6, 1.4, 2.4), m.black, { name: 'saddle', position: [SMOKEBOX.x - 0.1, 2.2, 0] });
  // Firebox wrapper between boiler and cab.
  kit.addPart(loco, createBoxFactory(1.2, 2.2, 2.7), m.black, { name: 'firebox', position: [-2.9, 3.3, 0] });
}

function addBoilerFittings(kit: PartKit, loco: THREE.Object3D, m: LocoMaterials, withLights: boolean) {
  const top = BOILER.y + BOILER.radius;
  // Stack: tapered, with a flared lip.
  kit.addPart(loco, createLatheFactory([new THREE.Vector2(0.62, 0), new THREE.Vector2(0.46, 0.25), new THREE.Vector2(0.42, 0.95),
    new THREE.Vector2(0.52, 1.25), new THREE.Vector2(0.64, 1.4), new THREE.Vector2(0.6, 1.5), new THREE.Vector2(0.44, 1.5)], 18), m.black,
  { name: 'stack', position: [SMOKEBOX.x - 0.35, top - 0.15, 0] });
  const dome = [new THREE.Vector2(0.9, 0), new THREE.Vector2(0.72, 0.18), new THREE.Vector2(0.66, 0.55), new THREE.Vector2(0.6, 0.78),
    new THREE.Vector2(0.45, 0.98), new THREE.Vector2(0.22, 1.07), new THREE.Vector2(0, 1.1)];
  kit.addPart(loco, createLatheFactory(dome, 18), m.black, { name: 'sand_dome', position: [2.0, top - 0.25, 0] });
  kit.addPart(loco, createLatheFactory(dome, 18), m.black, { name: 'steam_dome', position: [-0.4, top - 0.25, 0], scale: [1, 0.9, 1] });
  for (const x of [2.0, -0.4]) {
    kit.addPart(loco, createCylinderFactory({ radiusTop: 0.68, radiusBottom: 0.7, height: 0.08, lowRadial: 18 }), m.brass, { name: 'dome_ring', position: [x, top + 0.32, 0] });
  }
  // Bell on its yoke, whistle, safety valve.
  kit.addPart(loco, createBoxFactory(0.12, 0.55, 0.7), m.black, { name: 'bell_yoke', position: [3.4, top + 0.2, 0] });
  kit.addPart(loco, createLatheFactory([new THREE.Vector2(0.34, 0), new THREE.Vector2(0.3, 0.07), new THREE.Vector2(0.22, 0.3),
    new THREE.Vector2(0.13, 0.43), new THREE.Vector2(0, 0.47)], 16), m.brass, { name: 'bell', position: [3.4, top + 0.12, 0] });
  kit.addPart(loco, createLatheFactory([new THREE.Vector2(0.06, 0), new THREE.Vector2(0.06, 0.3), new THREE.Vector2(0.14, 0.34),
    new THREE.Vector2(0.14, 0.75), new THREE.Vector2(0.08, 0.82), new THREE.Vector2(0, 0.85)], 10), m.brass, { name: 'whistle', position: [-1.6, top - 0.05, 0.3] });
  kit.addPart(loco, createCylinderFactory({ radiusTop: 0.1, radiusBottom: 0.12, height: 0.45, lowRadial: 8 }), m.brass, { name: 'safety_valve', position: [-1.6, top + 0.1, -0.3] });
  // Headlight on the smokebox front, with a brass rim.
  const lampX = SMOKEBOX.x + 0.4, lampY = top + 0.45;
  kit.addPart(loco, createBoxFactory(0.8, 0.85, 0.8), m.black, { name: 'headlight_case', position: [lampX, lampY, 0] });
  kit.addPart(loco, createBoxFactory(0.95, 0.12, 0.95), m.black, { position: [lampX, lampY + 0.48, 0] });
  kit.addPart(loco, createCylinderFactory({ radiusTop: 0.33, radiusBottom: 0.33, height: 0.12, lowRadial: 16 }), m.brass,
    { name: 'headlight_rim', position: [lampX + 0.42, lampY, 0], rotation: ALONG_X });
  kit.addPart(loco, createCylinderFactory({ radiusTop: 0.27, radiusBottom: 0.27, height: 0.05, lowRadial: 16 }), m.headlamp,
    { name: 'headlight', position: [lampX + 0.48, lampY, 0], rotation: ALONG_X, castShadow: false });
  if (withLights) {
    const spot = new THREE.SpotLight('#fff1c8', 400, 60, 0.45, 0.6, 2);
    spot.position.set(lampX + 0.5, lampY, 0);
    spot.target.position.set(30, 0, 0);
    loco.add(spot, spot.target);
  }
  // Handrails along both sides on stanchions, an air pump on the right running board.
  for (const side of [-1, 1]) {
    const z = side * (BOILER.radius + 0.18), y = BOILER.y + 0.55;
    kit.addPart(loco, createCylinderFactory({ radiusTop: 0.035, radiusBottom: 0.035, height: 7.4, lowRadial: 6 }), m.steel,
      { name: 'handrail', position: [1.1, y, z], rotation: ALONG_X });
    for (const x of [-2.2, 0.0, 2.2, 4.4]) {
      kit.addPart(loco, createBoxFactory(0.05, 0.05, 0.22), m.steel, { name: 'stanchion', position: [x, y, z - side * 0.1] });
    }
  }
  kit.addPart(loco, createCylinderFactory({ radiusTop: 0.3, radiusBottom: 0.3, height: 1.2, lowRadial: 12 }), m.black,
    { name: 'air_pump', position: [1.2, 3.25, 1.95] });
  kit.addPart(loco, createCylinderFactory({ radiusTop: 0.2, radiusBottom: 0.32, height: 0.18, lowRadial: 12 }), m.brass,
    { name: 'air_pump_cap', position: [1.2, 3.94, 1.95] });
}

function addFrameAndCab(kit: PartKit, loco: THREE.Object3D, m: LocoMaterials) {
  kit.addPart(loco, createBoxFactory(12.6, 0.5, 2.2), m.black, { name: 'frame', position: [0.2, 1.75, 0] });
  // Running boards with the classic white edge, steps down at the front.
  for (const side of [-1, 1]) {
    const z = side * 1.95;
    kit.addPart(loco, createBoxFactory(7.8, 0.1, 0.6), m.black, { name: 'running_board', position: [0.8, 2.5, z] });
    kit.addPart(loco, createBoxFactory(7.8, 0.14, 0.04), m.white, { name: 'running_board_edge', position: [0.8, 2.49, z + side * 0.31] });
    kit.addPart(loco, createBoxFactory(0.4, 0.06, 0.45), m.black, { name: 'step', position: [4.9, 1.55, side * 1.9] });
    kit.addPart(loco, createBoxFactory(0.05, 0.95, 0.05), m.black, { position: [4.9, 2.0, side * 2.1] });
  }
  // Cylinders with steam chests, heads and crosshead guides.
  for (const side of [-1, 1]) {
    const z = side * 2.2;
    kit.addPart(loco, createCylinderFactory({ radiusTop: 0.55, radiusBottom: 0.55, height: 1.6, lowRadial: 16 }), m.black,
      { name: 'cylinder', position: [CYLINDER_X, DRIVER_RADIUS + 0.05, z], rotation: ALONG_X });
    for (const dx of [-0.82, 0.82]) {
      kit.addPart(loco, createCylinderFactory({ radiusTop: 0.6, radiusBottom: 0.6, height: 0.08, lowRadial: 16 }), m.steel,
        { name: 'cylinder_head', position: [CYLINDER_X + dx, DRIVER_RADIUS + 0.05, z], rotation: ALONG_X });
    }
    kit.addPart(loco, createBoxFactory(1.5, 0.45, 0.8), m.black, { name: 'steam_chest', position: [CYLINDER_X, DRIVER_RADIUS + 0.75, z - side * 0.05] });
    for (const dy of [-0.2, 0.2]) {
      kit.addPart(loco, createBoxFactory(1.3, 0.06, 0.08), m.steel, { name: 'guide', position: [CYLINDER_X - 1.4, DRIVER_RADIUS + dy, side * 1.97] });
    }
  }
  // Pilot: red beam, V of slats, coupler.
  kit.addPart(loco, createBoxFactory(0.4, 0.5, 3.4), m.red, { name: 'pilot_beam', position: [6.55, 1.6, 0] });
  for (let i = 0; i < 9; i++) {
    const z = -1.45 + (i / 8) * 2.9;
    kit.addPart(loco, createBoxFactory(0.08, 1.3, 0.12), m.red,
      { name: 'pilot_slat', position: [6.95 + 0.45 * (1 - Math.abs(z) / 1.6), 0.85, z], rotation: [0, 0, 0.6] });
  }
  kit.addPart(loco, createBoxFactory(0.9, 0.12, 3.0), m.red, { name: 'pilot_base', position: [7.15, 0.3, 0] });
  kit.addPart(loco, createBoxFactory(0.6, 0.35, 0.5), m.black, { name: 'coupler', position: [7.2, 1.45, 0] });

  // Cab: posts and panels around two window openings per side, a lit firebox door inside, a three-piece roof.
  const cab = { from: -5.9, to: -3.5, floor: 2.3, top: 5.6, half: 1.7 } as const;
  const cabMid = (cab.from + cab.to) / 2, cabLength = cab.to - cab.from;
  kit.addPart(loco, createBoxFactory(cabLength, 0.15, cab.half * 2), m.black, { name: 'cab_floor', position: [cabMid, cab.floor, 0] });
  kit.addPart(loco, createBoxFactory(0.12, cab.top - cab.floor, cab.half * 2), m.black, { name: 'cab_front', position: [cab.to, (cab.top + cab.floor) / 2, 0] });
  for (const side of [-1, 1]) {
    const z = side * cab.half;
    kit.addPart(loco, createBoxFactory(cabLength, 1.9, 0.12), m.black, { name: 'cab_side', position: [cabMid, cab.floor + 0.95, z] });
    kit.addPart(loco, createBoxFactory(cabLength, 0.45, 0.12), m.black, { name: 'cab_side', position: [cabMid, cab.top - 0.22, z] });
    for (const x of [cab.to - 0.12, cabMid, cab.from + 0.12]) {
      kit.addPart(loco, createBoxFactory(0.24, cab.top - cab.floor - 2.35, 0.12), m.black, { name: 'cab_post', position: [x, cab.floor + 1.9 + (cab.top - cab.floor - 2.35) / 2, z] });
    }
    kit.addPart(loco, createBoxFactory(cabLength + 0.1, 0.07, 0.16), m.white, { name: 'cab_stripe', position: [cabMid, cab.floor + 1.55, z + side * 0.03] });
    kit.addPart(loco, createBoxFactory(0.05, 1.4, 0.05), m.steel, { name: 'grab_iron', position: [cab.from - 0.08, cab.floor + 0.9, z] });
  }
  // A dim warm cab lamp up under the roof; the firebox door below carries the glow.
  kit.addPart(loco, createBoxFactory(0.3, 0.3, 0.3), m.cabGlow, { name: 'cab_light', position: [cab.from + 0.6, cab.top - 0.35, 0], castShadow: false });
  kit.addPart(loco, createBoxFactory(0.1, 1.6, 2.9), m.black, { name: 'cab_back', position: [cab.from + 0.05, cab.floor + 2.0, 0] });
  kit.addPart(loco, createBoxFactory(0.12, 0.55, 0.75), m.fireGlow, { name: 'firebox_door', position: [cab.to - 0.1, cab.floor + 1.0, 0], castShadow: false });
  for (const side of [-1, 0, 1]) {
    const slope = 0.32;
    kit.addPart(loco, createBoxFactory(cabLength + 0.8, 0.1, side === 0 ? 1.6 : 1.2), m.black,
      { name: 'cab_roof', position: [cabMid - 0.2, cab.top + 0.15 - Math.abs(side) * 0.25, side * 1.35], rotation: [side * slope, 0, 0] });
  }
}

function addChristmasDressing(kit: PartKit, loco: THREE.Object3D, rng: Rng, christmas: ChristmasMaterials, bulbs: THREE.Material) {
  const wreath = addFirWreath(kit, loco, rng, christmas, 0.62);
  wreath.rotation.y = Math.PI / 2;
  wreath.position.set(SMOKEBOX.x + SMOKEBOX.length / 2 + 0.25, BOILER.y - 0.15, 0);
  const spots: THREE.Vector3[] = [];
  for (const side of [-1, 1]) {
    const z = side * (BOILER.radius + 0.24), y = BOILER.y + 0.58;
    for (const [from, to] of [[-2.2, 0.0], [0.0, 2.2], [2.2, 4.4]] as const) {
      // The swag helper hangs sprigs out toward +z: turn it to face out of each side of the boiler.
      const swag = new THREE.Group();
      swag.rotation.y = side > 0 ? 0 : Math.PI;
      swag.updateMatrix();
      loco.add(swag);
      const swagSpots: THREE.Vector3[] = [];
      addFirSwag(kit, swag, rng, christmas, new THREE.Vector3(side * from, y, Math.abs(z) - 0.1), new THREE.Vector3(side * to, y, Math.abs(z) - 0.1), 0.35, swagSpots);
      spots.push(...swagSpots.map((spot) => spot.applyMatrix4(swag.matrix)));
    }
    spots.push(...spaceBulbsAlong(new THREE.Vector3(-6.2, 5.45, side * 1.95), new THREE.Vector3(-3.2, 5.45, side * 1.95), 6));
  }
  addBulbString(kit, loco, spots, bulbs, 0.07);
  // A red bow on the bell.
  kit.addPart(loco, createBoxFactory(0.12, 0.12, 0.3), christmas.ribbon, { name: 'bell_bow', position: [3.4, BOILER.y + BOILER.radius + 0.55, 0] });
}

export function buildLocomotive(kit: PartKit, rng: Rng, o: {
  headlight: boolean; withLights: boolean; christmas: ChristmasMaterials; bulbs: THREE.Material; wheelMaterial: THREE.Material;
}): { loco: THREE.Group; wheels: THREE.Mesh[]; wheelRadius: number; length: number; rods: RodLinkage } {
  const loco = new THREE.Group();
  const m = createLocoMaterials(o.headlight);
  addBoiler(kit, loco, m);
  addBoilerFittings(kit, loco, m, o.withLights);
  addFrameAndCab(kit, loco, m);
  addChristmasDressing(kit, loco, rng, o.christmas, o.bulbs);

  const drivers = createSpokedWheelsetGeometry({ radius: DRIVER_RADIUS, spokes: 14, crank: { radius: CRANK_RADIUS, angles: CRANK_ANGLES } });
  const wheels = DRIVER_XS.map((x) => addWheelset(kit, loco, drivers, o.wheelMaterial, x, DRIVER_RADIUS));
  // Pony and trailing wheels turn faster for their size: scale their turn to match the drivers' rolling.
  const pony = addWheelset(kit, loco, createSpokedWheelsetGeometry({ radius: 0.65, spokes: 8, crank: null }), o.wheelMaterial, 5.6, 0.65);
  const trailing = addWheelset(kit, loco, createSpokedWheelsetGeometry({ radius: 0.75, spokes: 9, crank: null }), o.wheelMaterial, -4.7, 0.75);
  pony.userData.turnScale = DRIVER_RADIUS / 0.65;
  trailing.userData.turnScale = DRIVER_RADIUS / 0.75;
  const rods = addRodLinkage(kit, loco, {
    driverXs: DRIVER_XS, mainDriverX: DRIVER_XS[1], axleY: DRIVER_RADIUS, crankRadius: CRANK_RADIUS, crankAngles: CRANK_ANGLES,
    mainRodLength: 3.7, cylinderX: CYLINDER_X, rodMaterial: m.steel,
  });
  return { loco, wheels: [...wheels, pony, trailing], wheelRadius: DRIVER_RADIUS, length: 15, rods };
}
