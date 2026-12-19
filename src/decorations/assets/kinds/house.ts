import * as THREE from 'three';
import {
  createBoxFactory, createCylinderFactory, createDeformedFactory, createSegmentedBoxFactory,
} from '../geometry';
import {
  HOUSE_WALL_COLORS, ROOF_COLORS, WARM_LIGHT, createGlowMaterial, createGlowPool, createSnowMaterial, createSurfaceMaterial,
} from '../materials';
import {
  createNoiseRelief, createShingleRelief, createSidingRelief,
  createWoodGrainRelief, type ReliefFn,
} from '../relief';
import type { PartKit } from '../parts';
import { sampleFractalNoise, type Rng } from '../rng';
import { defineAsset } from '../types';
import { addPaperStar } from './houseStar';
import { addIcicleRow } from './icicles';
import type { BrickStyle } from '../surface';
import type { HouseSurfaceLibrary } from '../houseSurfaces/bakeHouseSurfaces';
import type { HouseSurfaceKind } from '../houseSurfaces/houseSurfaceShaders';
import {
  addBulbRun, addDoorLantern, addFirSwag, addFirWreath, addLittleFir, createChristmasMaterials, type ChristmasMaterials,
} from './houseChristmas';

export type HouseParams = {
  seed: number; style: string; floors: number; width: number; depth: number; lightsOn: boolean;
  lightColor: string; snow: boolean; icicles: boolean; wreath: boolean; flicker: boolean;
};

const STYLES = ['random', 'brick', 'clapboard', 'plaster'] as const;

interface WindowSpec { x: number; y: number; w: number; h: number; face: 'front' | 'back' | 'left' | 'right' }

/** Frame bar width of every window (cm): an open window's clear opening is its size minus this. */
const WINDOW_FRAME_BAR = 0.12;

/**
 * A framed window: lit pane, mullion cross, sill. Faces outward from a wall at local z = 0.
 * An open window has no pane and no mullions: something else (a portal) fills the opening.
 */
function addWindow(kit: PartKit, parent: THREE.Object3D, w: number, h: number, frame: THREE.Material,
  pane: THREE.Material, rng: Rng, shutters: THREE.Material | null, open = false, snow: THREE.Material | null = null) {
  const g = new THREE.Group();
  parent.add(g);
  if (!open) kit.addPart(g, createBoxFactory(w, h, 0.05), pane, { name: 'window_pane', position: [0, 0, 0.0], castShadow: false });
  const t = WINDOW_FRAME_BAR, d = 0.16;
  kit.addPart(g, createBoxFactory(w + t, t, d, createWoodGrainRelief('x', 0.01)), frame, { position: [0, h / 2, 0.02] });
  kit.addPart(g, createBoxFactory(w + t * 2, t * 1.2, d * 1.6), frame, { name: 'sill', position: [0, -h / 2 - t * 0.3, 0.06] });
  kit.addPart(g, createBoxFactory(t, h, d), frame, { position: [-w / 2, 0, 0.02] });
  kit.addPart(g, createBoxFactory(t, h, d), frame, { position: [w / 2, 0, 0.02] });
  // Crown: a head casing with a drip cap over it.
  kit.addPart(g, createBoxFactory(w + t * 3, t * 1.4, d * 1.2), frame, { name: 'window_head', position: [0, h / 2 + t * 1.1, 0.04] });
  kit.addPart(g, createBoxFactory(w + t * 3.6, t * 0.45, d * 1.9), frame, { name: 'drip_cap', position: [0, h / 2 + t * 2, 0.07] });
  if (snow) {
    kit.addPart(g, createDeformedFactory(createSegmentedBoxFactory(w + t * 1.6, 0.09, d * 1.4, 0.25), (v) => {
      if (v.y > 0) v.y += 0.04 * Math.cos((v.x / (w + t * 1.6)) * Math.PI) - 0.02 * Math.abs(Math.sin(v.x * 9.0));
    }), snow, { name: 'sill_snow', position: [0, -h / 2 - t * 0.3 + t * 0.6 + 0.04, 0.07] });
    kit.addPart(g, createBoxFactory(w + t * 3.2, 0.07, d * 1.3), snow, { name: 'head_snow', position: [0, h / 2 + t * 2 + 0.05, 0.07] });
  }
  if (!open) {
    kit.addPart(g, createBoxFactory(t * 0.5, h, d * 0.6), frame, { position: [0, 0, 0.02] });
    kit.addPart(g, createBoxFactory(w, t * 0.5, d * 0.6), frame, { position: [0, h * 0.1, 0.02] });
  }
  if (shutters) {
    for (const s of [-1, 1]) {
      kit.addPart(g, createBoxFactory(w * 0.5, h * 1.05, 0.06, createSidingRelief(0.12, 0.015)), shutters,
        { name: 'shutter', position: [s * (w * 0.75 + t), 0, 0.03], rotation: [0, s * rng.range(0, 0.25), 0] });
    }
  }
  return g;
}

/** The window left open by `buildHouse(..., { openWindow: true })`: an empty group at the opening's center, facing local +z (cm). */
export interface OpenHouseWindow {
  anchor: THREE.Object3D;
  width: number;
  height: number;
  /** Half size of the opening the frame leaves clear. */
  clearHalfWidth: number;
  clearHalfHeight: number;
}

export function buildHouse(kit: PartKit, parent: THREE.Object3D, rng: Rng, p: HouseParams, withLights: boolean,
  options: {
    openWindow?: boolean; foundationDepth?: number;
    /** Something else carries the house (a rock spike): no base plate or ground snow, and what stood on the plate moves in close. */
    perched?: boolean;
    /** Baked surface maps; without it, the house uses flat colors. */
    surfaces?: HouseSurfaceLibrary;
    /** Shared across houses so their decorations batch together. */
    christmas?: ChristmasMaterials;
  } = {}) {
  const style = p.style === 'random' ? rng.pick(STYLES.slice(1)) : p.style;
  const wallColor = style === 'brick' ? rng.pick(['#8f3b2e', '#a14a3b', '#7a3328']) : rng.pick(HOUSE_WALL_COLORS);
  const roofColor = rng.pick(ROOF_COLORS);
  const trimColor = rng.pick(['#f1ece0', '#2e2a26', '#3d5a45', '#efe6d2']);
  const W = p.width, D = p.depth, floorH = 4.4, wallH = floorH * p.floors;
  const roofH = rng.range(0.45, 0.65) * W, overhang = 0.5;

  const mortar = rng.pick(['#b3aba0', '#9c948a', '#c9c1b5']);
  const surface = (kind: HouseSurfaceKind, color: string, roughness: number, colorB?: string): THREE.MeshStandardMaterial =>
    options.surfaces?.createSurfaceMaterial(kind, color, { seed: p.seed % 7, colorB }) ?? createSurfaceMaterial(color, roughness);
  const wall = surface(style === 'brick' ? 'brick' : style === 'clapboard' ? 'clapboard' : 'plaster', wallColor, 0.9, mortar);
  const roof = surface('shingle', roofColor, 0.75);
  const trim = surface('paintedWood', trimColor, 0.6);
  const snow = options.surfaces?.createSurfaceMaterial('snow', '#f4f7ff') ?? createSnowMaterial();
  const stone = surface('stone', '#8a8176', 0.9, '#4d4842');
  const lightColor = new THREE.Color(p.lightColor);
  const roomView = options.surfaces?.readWindowRoomTexture() ?? null;
  const pane = p.lightsOn
    ? createGlowMaterial(lightColor, 2.2, { color: '#1a1410', emissiveMap: roomView })
    : createSurfaceMaterial('#1b2430', 0.1, 0.2);
  const unlitPane = createSurfaceMaterial('#1b2430', 0.1, 0.2);
  const shutters = rng.chance(0.5) ? surface('louver', rng.pick(['#2f4a3a', '#6b2b2b', '#2c3e57']), 0.7) : null;
  const christmas = options.christmas ?? createChristmasMaterials(snow, lightColor);

  const house = new THREE.Group();
  parent.add(house);
  // Village base plate with snow, like a ceramic Christmas-village piece.
  const baseW = W + 4, baseD = D + 5;
  // The plate's top sits at 0.5; a foundation extends it down into uneven ground so it never floats.
  const baseH = 0.5 + (options.foundationDepth ?? 0);
  if (!options.perched) kit.addPart(house, createSegmentedBoxFactory(baseW, baseH, baseD, 1), stone, { name: 'base', position: [0, 0.5 - baseH / 2, 0] });
  if (p.snow && !options.perched) {
    // Snow drifts up against the walls and dips around the doorstep.
    const halfW = W / 2 + 0.15, halfD = D / 2 + 0.15;
    kit.addPart(house, createDeformedFactory(createSegmentedBoxFactory(baseW - 0.2, 0.3, baseD - 0.2, 0.45), (v) => {
      if (v.y <= 0) return;
      const gap = Math.hypot(Math.max(0, Math.abs(v.x) - halfW), Math.max(0, Math.abs(v.z) - halfD));
      const drift = 0.32 * Math.exp(-gap / 0.55) * (0.8 + 0.2 * Math.sin(v.x * 2.3 + v.z * 1.7));
      v.y += 0.12 * Math.sin(v.x * 0.7 + p.seed) * Math.cos(v.z * 0.6) + drift;
    }), snow, { name: 'ground_snow', position: [0, 0.62, 0] });
  }

  const body = new THREE.Group();
  body.position.y = 0.6;
  house.add(body);
  const brick: BrickStyle | undefined = style === 'brick'
    ? { clay: wallColor, mortar, brickCm: 0.45, wear: rng.range(0.3, 0.6) }
    : undefined;
  kit.addPart(body, createSegmentedBoxFactory(W, wallH, D, 0.6), wall, { name: 'walls', position: [0, wallH / 2, 0], brick: brick && { ...brick, offset: [0, wallH / 2, 0] }, texelWeight: brick ? 2.2 : 1 });
  kit.addPart(body, createSegmentedBoxFactory(W + 0.3, 0.5, D + 0.3, 0.6), stone, { name: 'plinth', position: [0, 0.25, 0] });
  // Corner boards.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    kit.addPart(body, createBoxFactory(0.25, wallH, 0.25, createWoodGrainRelief('y', 0.01)), trim, { position: [sx * W / 2, wallH / 2, sz * D / 2] });
  }

  // Gable roof: two slabs mitered at the ridge plane (x = 0), so they meet in one clean triangle.
  // The gable walls fill the triangle under them exactly: roof underside passes through (±W/2, wallH).
  const tan = roofH / (W / 2), cos = Math.cos(Math.atan(tan));
  const ridgeY = wallH + roofH, run = W / 2 + overhang, thickness = 0.3, depth = D + overhang * 2;
  const gable = createGableFactory(W, roofH);
  for (const sz of [-1, 1]) {
    kit.addPart(body, gable, wall, { name: 'gable', position: [0, wallH, sz * D / 2], rotation: [0, sz > 0 ? 0 : Math.PI, 0], brick: brick && { ...brick, offset: [0, wallH, 0] }, texelWeight: brick ? 2.2 : 1 });
  }
  for (const side of [-1, 1] as const) {
    kit.addPart(body, createMiteredSlabFactory(side, run, tan, cos, ridgeY, 0, thickness, depth, createShingleRelief(0.38, 0.45, 0.06, p.seed + side)),
      roof, { name: 'roof', texelWeight: 1.4 });
    if (p.snow) {
      kit.addPart(body, createSnowBlanketFactory(side, run, tan, cos, ridgeY, thickness / cos, 0.42, depth, p.seed + 3),
        snow, { name: 'roof_snow' });
    } else {
      kit.addPart(body, createMiteredSlabFactory(side, 0.45, tan, cos, ridgeY, thickness / cos, 0.12, depth + 0.05), trim, { name: 'ridge_cap' });
    }
    if (p.icicles) {
      const eave = new THREE.Group();
      eave.position.set(side * (run - 0.12), ridgeY - run * tan + 0.05, 0);
      eave.rotation.y = Math.PI / 2;
      body.add(eave);
      addIcicleRow(kit, eave, rng, { span: depth * 0.9, count: Math.round(D * 1.6), maxLength: 0.9, tint: '#d8ecff', drips: false });
    }
  }

  // Barge boards along both front and back rakes, and string lights under the front ones.
  const rakeLength = run / cos, rakeAngle = Math.atan(tan);
  for (const sz of [-1, 1]) for (const side of [-1, 1]) {
    const mid = new THREE.Vector3(side * run / 2, ridgeY - (run / 2) * tan - 0.05, sz * (depth / 2 + 0.04));
    kit.addPart(body, createBoxFactory(rakeLength, 0.42, 0.1), trim,
      { name: 'barge_board', position: [mid.x, mid.y, mid.z], rotation: [0, 0, -side * rakeAngle] });
    if (sz > 0) {
      const drop = 0.3 / cos;
      addBulbRun(kit, body, christmas, new THREE.Vector3(side * (run - 0.2), ridgeY - (run - 0.2) * tan - drop, mid.z + 0.08),
        new THREE.Vector3(side * 0.25, ridgeY - 0.25 * tan - drop, mid.z + 0.08), 0.42, side > 0 ? 2 : 0);
    }
  }

  // The home we zoom into wears a paper star in its gable, as large as the bulbs along the rakes allow.
  if (options.perched) {
    const inscribed = (W * roofH) / (W + 2 * Math.hypot(W / 2, roofH));
    addPaperStar(kit, body, inscribed * 0.74).position.set(0, wallH + inscribed * 0.98, D / 2 + 0.02);
  }

  // Chimney: from inside the roof to above the ridge.
  let flue: THREE.Object3D | null = null;
  if (rng.chance(0.8)) {
    const cx = rng.pick([-1, 1]) * W * 0.22, cz = rng.range(-D * 0.25, D * 0.25);
    const top = ridgeY + 1.3, bottom = ridgeY - (Math.abs(cx) + 0.6) * tan;
    const brickMat = options.surfaces?.createSurfaceMaterial('brick', '#7d3a2d', { colorB: '#a39a8e', seed: 5 }) ?? createSurfaceMaterial('#7d3a2d', 0.9);
    kit.addPart(body, createBoxFactory(1.1, top - bottom, 1.1, createNoiseRelief(0.01, 1)), brickMat,
      { name: 'chimney', position: [cx, (top + bottom) / 2, cz], brick: { clay: '#7d3a2d', mortar: '#a39a8e', brickCm: 0.45, wear: 0.6 }, texelWeight: 2.2 });
    kit.addPart(body, createBoxFactory(1.35, 0.25, 1.35), stone, { name: 'chimney_cap', position: [cx, top + 0.12, cz] });
    flue = new THREE.Object3D();
    flue.position.set(cx, top + 0.2, cz);
    body.add(flue);
  }

  // Door with wreath on the front (+z) wall.
  const doorX = rng.chance(0.5) ? 0 : rng.range(-W * 0.25, W * 0.25);
  const doorColor = rng.pick(['#6b2b2b', '#2f4a3a', '#2c3e57', '#4a2e1f']);
  const door = new THREE.Group();
  door.position.set(doorX, 0.5 + 1.25, D / 2 + 0.04);
  body.add(door);
  const doorMaterial = surface('paintedWood', doorColor, 0.6);
  kit.addPart(door, createBoxFactory(1.3, 2.5, 0.12), doorMaterial, { name: 'door' });
  // Four raised panels, a casing with a head, and a brass knob and kick plate.
  for (const [px, py, ph] of [[-0.3, 0.62, 0.95], [0.3, 0.62, 0.95], [-0.3, -0.6, 0.95], [0.3, -0.6, 0.95]] as const) {
    kit.addPart(door, createBoxFactory(0.42, ph, 0.05), doorMaterial, { name: 'door_panel', position: [px, py, 0.075] });
  }
  for (const sx of [-1, 1]) kit.addPart(door, createBoxFactory(0.16, 2.6, 0.18), trim, { name: 'door_casing', position: [sx * 0.73, 0.05, 0.03] });
  kit.addPart(door, createBoxFactory(1.75, 0.22, 0.26), trim, { name: 'door_head', position: [0, 1.38, 0.05] });
  kit.addPart(door, createBoxFactory(1.95, 0.08, 0.42), trim, { name: 'door_drip_cap', position: [0, 1.52, 0.1] });
  if (p.snow) kit.addPart(door, createBoxFactory(1.9, 0.08, 0.38), snow, { name: 'door_head_snow', position: [0, 1.6, 0.11] });
  kit.addPart(door, createDoorKnobFactory(), christmas.brass, { position: [0.45, -0.1, 0.12], rotation: [Math.PI / 2, 0, 0], castShadow: false });
  kit.addPart(door, createBoxFactory(1.1, 0.16, 0.02), christmas.brass, { name: 'kick_plate', position: [0, -1.12, 0.07] });
  if (p.wreath) {
    const wreath = addFirWreath(kit, door, rng, christmas, 0.36);
    wreath.position.set(0, 0.55, 0.12);
    addFirSwag(kit, door, rng, christmas, new THREE.Vector3(-0.85, 1.45, 0.2), new THREE.Vector3(0.85, 1.45, 0.2), 0.28);
  }
  const lantern = new THREE.Group();
  lantern.position.set(doorX + (doorX > 0 ? -1.05 : 1.05), 0.5 + 2.1, D / 2);
  body.add(lantern);
  addDoorLantern(kit, lantern, christmas);
  // Doorstep: two stone steps.
  kit.addPart(body, createBoxFactory(1.9, 0.3, 0.9), stone, { name: 'doorstep', position: [doorX, 0.15, D / 2 + 0.45] });
  kit.addPart(body, createBoxFactory(1.6, 0.2, 0.5), stone, { name: 'doorstep', position: [doorX, 0.4, D / 2 + 0.25] });
  // Little snowy firs at the front corners of the base plate.
  for (const sx of [-1, 1]) {
    if (options.perched && sx < 0) {
      rng.next(); // no room for it on the rock; the rest of the house keeps its random sequence
      continue;
    }
    const fir = new THREE.Group();
    if (options.perched) fir.position.set(sx * (W / 2 + 0.75), 0.05, -D / 2 + 0.4);
    else fir.position.set(sx * (W / 2 + 1.0), 0.15, D / 2 + 1.35);
    body.add(fir);
    addLittleFir(kit, fir, rng, christmas, sx > 0 ? 2.6 : 2.0);
  }

  // Windows on every floor and face.
  const windows: WindowSpec[] = [];
  for (let f = 0; f < p.floors; f++) {
    const y = 0.5 + f * floorH + floorH * 0.55;
    const frontSlots = Math.max(2, Math.floor(W / 2.6));
    for (let i = 0; i < frontSlots; i++) {
      const x = -W / 2 + (W / frontSlots) * (i + 0.5);
      if (f === 0 && Math.abs(x - doorX) < 1.6) continue;
      windows.push({ x, y, w: 1.0, h: 1.4, face: 'front' }, { x, y, w: 1.0, h: 1.4, face: 'back' });
    }
    const sideSlots = Math.max(1, Math.floor(D / 3));
    for (let i = 0; i < sideSlots; i++) {
      const x = -D / 2 + (D / sideSlots) * (i + 0.5);
      windows.push({ x, y, w: 0.9, h: 1.3, face: 'left' }, { x, y, w: 0.9, h: 1.3, face: 'right' });
    }
  }
  const pool: THREE.Mesh[] = [];
  let openWindow: OpenHouseWindow | null = null;
  for (const spec of windows) {
    const lit = p.lightsOn && rng.chance(0.8);
    const holder = new THREE.Group();
    const faceRot = { front: 0, right: Math.PI / 2, back: Math.PI, left: -Math.PI / 2 }[spec.face];
    const halfDepth = spec.face === 'front' || spec.face === 'back' ? D / 2 : W / 2;
    holder.rotation.y = faceRot;
    holder.position.y = spec.y;
    body.add(holder);
    // The first ground-floor front window is the open one.
    const open = !!options.openWindow && !openWindow && spec.face === 'front' && spec.y < floorH;
    const win = addWindow(kit, holder, spec.w, spec.h, trim, lit ? pane : unlitPane, rng, shutters, open, p.snow ? snow : null);
    win.position.set(spec.x, 0, halfDepth + 0.03);
    if (open) {
      openWindow = {
        anchor: win, width: spec.w, height: spec.h,
        clearHalfWidth: (spec.w - WINDOW_FRAME_BAR) / 2, clearHalfHeight: (spec.h - WINDOW_FRAME_BAR) / 2,
      };
    }
    if (lit && spec.y < floorH) {
      const glow = createGlowPool(lightColor, options.perched ? 1.1 : 1.6, 0.35);
      glow.position.set(spec.x, -spec.y + 0.42, halfDepth + (options.perched ? 1 : 1.4));
      holder.add(glow);
      pool.push(glow);
    }
  }

  // One interior light spills from the windows onto the snow; the panes carry the bloom.
  let lamp: THREE.PointLight | null = null;
  if (p.lightsOn && withLights) {
    lamp = new THREE.PointLight(lightColor, 14, 16, 2);
    lamp.position.set(0, 1.6, D / 2 + 3.2);
    body.add(lamp);
  }
  return {
    openWindow: openWindow as OpenHouseWindow | null,
    /** The chimney's mouth, where smoke leaves; null without a chimney. */
    flue: flue as THREE.Object3D | null,
    doorX,
    animate: (time: number) => {
      if (!p.flicker || !p.lightsOn) return;
      const flicker = 0.85 + 0.1 * Math.sin(time * 7.3 + p.seed) + 0.05 * Math.sin(time * 17.1);
      if (pane instanceof THREE.MeshStandardMaterial) pane.emissiveIntensity = 2.2 * flicker;
      if (lamp) lamp.intensity = 14 * flicker;
    },
  };
}

function createDoorKnobFactory() {
  return createCylinderFactory({ radiusTop: 0.07, radiusBottom: 0.09, height: 0.12, lowRadial: 10 });
}

export const houseAsset = defineAsset<HouseParams>({
  id: 'house',
  label: 'Tiny homes',
  scaleNote: '1:48 village house: ~12 cm tall ≈ 6 m real',
  defaults: {
    seed: 3, style: 'brick', floors: 1, width: 8, depth: 7, lightsOn: true, lightColor: WARM_LIGHT,
    snow: true, icicles: true, wreath: true, flicker: true,
  },
  params: [
    { key: 'style', label: 'Walls', kind: 'select', options: STYLES },
    { key: 'floors', label: 'Floors', kind: 'number', min: 1, max: 3, step: 1 },
    { key: 'width', label: 'Width (cm)', kind: 'number', min: 5, max: 14, step: 0.5 },
    { key: 'depth', label: 'Depth (cm)', kind: 'number', min: 5, max: 12, step: 0.5 },
    { key: 'lightsOn', label: 'Lights inside', kind: 'boolean' },
    { key: 'lightColor', label: 'Light color', kind: 'color' },
    { key: 'flicker', label: 'Fireplace flicker', kind: 'boolean' },
    { key: 'snow', label: 'Snow', kind: 'boolean' },
    { key: 'icicles', label: 'Icicles on eaves', kind: 'boolean' },
    { key: 'wreath', label: 'Door wreath', kind: 'boolean' },
  ],
  build({ params, rng, kit, inGallery }) {
    return buildHouse(kit, kit.root, rng, params, !inGallery || params.lightsOn);
  },
});

/**
 * One roof slab as a box bent into place: box x runs ridge → eave, box y is thickness.
 * Every vertex at the ridge end lands on x = 0, so the left and right slabs share their ridge edge exactly.
 * The left slab is mirrored in x and z (a rotation, so faces keep their winding).
 */
function createMiteredSlabFactory(side: -1 | 1, run: number, tan: number, cos: number, ridgeY: number, lift: number,
  thickness: number, depth: number, relief?: ReliefFn) {
  const len = run / cos;
  return createDeformedFactory(createBoxFactory(len, thickness, depth, relief, 12), (v) => {
    const horizontal = (v.x + len / 2) * cos;
    const up = v.y + thickness / 2;
    v.set(side * horizontal, ridgeY + lift - horizontal * tan + up / cos, side * v.z);
  });
}

/**
 * Snow lying on one roof slab: thickest mid-slope, rounding off toward the eave and both gable ends,
 * lumpy on top, rolling a little past the eave and drooping over it. Built on the slab's own bend
 * (box x runs ridge → eave), so the two sides still meet at the ridge.
 */
function createSnowBlanketFactory(side: -1 | 1, run: number, tan: number, cos: number, ridgeY: number, lift: number,
  thickness: number, depth: number, seed: number) {
  const overhang = 0.22;
  const len = (run + overhang) / cos, width = depth + overhang * 2;
  /** 0 at an edge, rising like a quarter round to 1 at `radius` in. */
  const roundOff = (distance: number, radius: number) => {
    const t = Math.min(1, Math.max(0, distance / radius));
    return Math.sqrt(1 - (1 - t) * (1 - t));
  };
  return createDeformedFactory(createSegmentedBoxFactory(len, thickness, width, 0.28), (v) => {
    const fromEave = len / 2 - v.x, fromGable = width / 2 - Math.abs(v.z);
    if (v.y > 0) {
      const lumps = 0.22 * sampleFractalNoise(v.x * 0.9, 0, v.z * 0.9, 3, seed);
      const body = roundOff(fromEave, 0.7) * roundOff(fromGable, 0.6);
      v.y = -thickness / 2 + thickness * (0.22 + 0.78 * body) * (1 + lumps * body);
    }
    // Bend onto the roof like the slab under it.
    const horizontal = (v.x + len / 2) * cos;
    const up = v.y + thickness / 2;
    // Past the eave, the snow curls down over the edge.
    const past = Math.max(0, horizontal - run);
    const droop = 1.6 * past * past + 0.25 * past;
    // Toward the gable ends, it sags a touch over the barge boards.
    const sag = Math.max(0, 0.25 - fromGable) * 0.6;
    v.set(side * horizontal, ridgeY + lift - horizontal * tan + up / cos - droop - sag, side * v.z);
  });
}

/** The triangle under the roof on a gable end, facing +z, base on y = 0. Indexed, with one UV island per side. */
function createGableFactory(W: number, h: number) {
  const build = () => {
    const g = new THREE.BufferGeometry();
    const t = 0.02;
    g.setAttribute('position', new THREE.Float32BufferAttribute([-W / 2, 0, t, W / 2, 0, t, 0, h, t, W / 2, 0, -t, -W / 2, 0, -t, 0, h, -t], 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, -1, 0, 0, -1], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0.5, 1, 0, 0, 1, 0, 0.5, 1], 2));
    g.setIndex([0, 1, 2, 3, 4, 5]);
    g.addGroup(0, 3, 0);
    g.addGroup(3, 3, 0);
    return g;
  };
  return { bakeable: true, build };
}
