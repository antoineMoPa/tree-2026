import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { findBrickFaceUvRect } from "../materials/brick-maps";
import { METAL_TILE_METERS } from "../materials/metal-maps";
import { STONE_TILE_METERS } from "../materials/stone-maps";
import { BRICK_BORDER, COVER, FIREBOX_DEPTH, FRAME, HEARTH, LINER, OPENING } from "./fireplace-layout";
import { assignWorldBoxUVs, createWorldBox } from "./box-uv";

export interface CasingMaterials {
  brick: THREE.MeshStandardMaterial;
  mortar: THREE.MeshStandardMaterial;
  stone: THREE.MeshStandardMaterial;
  smokedIron: THREE.MeshStandardMaterial;
  blackMetal: THREE.MeshStandardMaterial;
  gold: THREE.MeshStandardMaterial;
  glass: THREE.MeshPhysicalMaterial;
}

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const METAL_TILE = new THREE.Vector2(METAL_TILE_METERS, METAL_TILE_METERS);
const STONE_TILE = new THREE.Vector2(STONE_TILE_METERS, STONE_TILE_METERS);
const PLASTER_TILE = new THREE.Vector2(1, 1);
/** The brick border is off for now; the wall runs straight to the insert frame. */
const SHOW_BRICK_BORDER = false;

/** One brick with rounded edges; every face shows one clay face from the brick study bake. */
function createBrick(center: THREE.Vector3, size: THREE.Vector3, faceIndex: number, fraction: number, material: THREE.Material): THREE.Mesh {
  const geometry = new RoundedBoxGeometry(size.x, size.y, size.z, 2, 0.0035);
  const rect = findBrickFaceUvRect(faceIndex);
  const width = (rect.max.x - rect.min.x) * fraction;
  const uv = geometry.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) {
    const u = THREE.MathUtils.clamp(uv.getX(i), 0, 1), v = THREE.MathUtils.clamp(uv.getY(i), 0, 1);
    uv.setXY(i, rect.min.x + u * width, rect.min.y + v * (rect.max.y - rect.min.y));
  }
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.copy(center);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * One brick wide border on each side of the insert. Odd courses hold a half
 * brick against the frame and a whole brick outside it, so the outer edge is toothed.
 */
function buildBrickBorder(materials: CasingMaterials): THREE.Group {
  const group = new THREE.Group();
  const b = BRICK_BORDER;
  const course = b.brickHeight + b.joint;
  const front = b.proud - 0.006;
  let faceIndex = 0;
  for (const side of [-1, 1]) {
    const inner = OPENING.right + FRAME.side + b.joint;
    for (let c = 0; c < b.courses; c++) {
      const y = FRAME.bottom + c * course + b.joint / 2 + b.brickHeight / 2;
      const pieces = c % 2 === 0
        ? [{ start: inner, length: b.brickLength }]
        : [{ start: inner, length: b.brickLength / 2 - b.joint / 2 }, { start: inner + b.brickLength / 2 + b.joint / 2, length: b.brickLength }];
      for (const piece of pieces) {
        const centerX = side * (piece.start + piece.length / 2);
        group.add(createBrick(v3(centerX, y, front - b.depth / 2), v3(piece.length, b.brickHeight, b.depth), faceIndex++ * 7 + c, piece.length / b.brickLength, materials.brick));
      }
      const last = pieces[pieces.length - 1]!;
      const outer = last.start + last.length + b.joint * 0.6;
      const xs = [side * (inner - b.joint), side * outer].sort((p, q) => p - q) as [number, number];
      group.add(createWorldBox(v3(xs[0], y - course / 2, -0.02), v3(xs[1], y + course / 2, b.proud - 0.008), materials.mortar, PLASTER_TILE));
    }
  }
  return group;
}

/** Stone hearth below the insert and stone cover above it. The plaster breast around them belongs to the room. */
export function buildHearthAndCover(materials: CasingMaterials): THREE.Group {
  const group = new THREE.Group();
  if (SHOW_BRICK_BORDER) group.add(buildBrickBorder(materials));
  group.add(createStoneSlab(v3(-HEARTH.halfWidth, 0, -0.02), v3(HEARTH.halfWidth, HEARTH.top, HEARTH.front), materials.stone));
  group.add(createStoneSlab(v3(-COVER.halfWidth, COVER.bottom, -0.02), v3(COVER.halfWidth, COVER.top, COVER.front), materials.stone));
  return group;
}

function createStoneSlab(min: THREE.Vector3, max: THREE.Vector3, material: THREE.Material): THREE.Mesh {
  const center = new THREE.Vector3().addVectors(min, max).multiplyScalar(0.5);
  const size = new THREE.Vector3().subVectors(max, min);
  const geometry = new RoundedBoxGeometry(size.x, size.y, size.z, 3, 0.008);
  assignWorldBoxUVs(geometry, new THREE.Matrix4().makeTranslation(center), STONE_TILE);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.copy(center);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Smoked cast-iron firebox: back, sides, floor and ceiling plates. */
export function buildFirebox(materials: CasingMaterials): THREE.Group {
  const group = new THREE.Group();
  const m = materials.smokedIron;
  const back = -FIREBOX_DEPTH;
  const t = LINER;
  group.add(createMetalBlockBetween(v3(OPENING.left, OPENING.bottom, back - t), v3(OPENING.right, OPENING.top, back), m, 0.004));
  group.add(createMetalBlockBetween(v3(OPENING.left, OPENING.bottom, back), v3(OPENING.left + t, OPENING.top, 0), m, 0.004));
  group.add(createMetalBlockBetween(v3(OPENING.right - t, OPENING.bottom, back), v3(OPENING.right, OPENING.top, 0), m, 0.004));
  group.add(createMetalBlockBetween(v3(OPENING.left + t, OPENING.bottom, back), v3(OPENING.right - t, OPENING.bottom + t, 0), m, 0.004));
  group.add(createMetalBlockBetween(v3(OPENING.left + t, OPENING.top - t, back), v3(OPENING.right - t, OPENING.top, 0), m, 0.004));
  return group;
}

function createMetalBlock(center: THREE.Vector3, size: THREE.Vector3, material: THREE.Material, radius = 0.004): THREE.Mesh {
  const geometry = new RoundedBoxGeometry(size.x, size.y, size.z, 3, Math.min(radius, size.x / 2, size.y / 2, size.z / 2) * 0.98);
  assignWorldBoxUVs(geometry, new THREE.Matrix4().makeTranslation(center), METAL_TILE);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.copy(center);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function createMetalBlockBetween(min: THREE.Vector3, max: THREE.Vector3, material: THREE.Material, radius?: number): THREE.Mesh {
  return createMetalBlock(new THREE.Vector3().addVectors(min, max).multiplyScalar(0.5), new THREE.Vector3().subVectors(max, min), material, radius);
}

function createRod(start: THREE.Vector3, end: THREE.Vector3, radius: number, material: THREE.Material): THREE.Mesh {
  const axis = new THREE.Vector3().subVectors(end, start);
  const geometry = new THREE.CylinderGeometry(radius, radius, axis.length(), 32, 1);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.addVectors(start, end).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize());
  mesh.castShadow = true;
  return mesh;
}

/** Vertical gold pull bar on two standoff posts. */
function buildDoorHandle(x: number, materials: CasingMaterials): THREE.Group {
  const group = new THREE.Group();
  const z = 0.032;
  const reach = 0.034;
  const lowY = 0.66, highY = 0.86;
  group.add(createRod(v3(x, lowY - 0.018, z + reach), v3(x, highY + 0.018, z + reach), 0.0075, materials.gold));
  for (const y of [lowY, highY]) {
    group.add(createRod(v3(x, y, z), v3(x, y, z + reach), 0.0055, materials.gold));
    const rose = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.012, 0.004, 32), materials.gold);
    rose.rotation.x = Math.PI / 2;
    rose.position.set(x, y, z + 0.002);
    group.add(rose);
  }
  for (const y of [lowY - 0.018, highY + 0.018]) {
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.0075, 24, 12), materials.gold);
    cap.position.set(x, y, z + reach);
    group.add(cap);
  }
  return group;
}

/** Blower lever: a gold rod in a slot of the lower grille, ending in a ball. */
function buildFanHandle(materials: CasingMaterials): THREE.Group {
  const group = new THREE.Group();
  const x = 0.335, y = 0.4, z = 0.024;
  group.add(createMetalBlockBetween(v3(x - 0.05, y - 0.007, z - 0.004), v3(x + 0.05, y + 0.007, z + 0.002), materials.blackMetal, 0.003));
  const lever = createRod(v3(x + 0.022, y, z - 0.002), v3(x + 0.022, y + 0.012, z + 0.055), 0.0045, materials.gold);
  group.add(lever);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.013, 32, 16), materials.gold);
  knob.position.set(x + 0.022, y + 0.013, z + 0.06);
  knob.castShadow = true;
  group.add(knob);
  return group;
}

/** Angled slats between two rails, like a convection grille. */
function buildLouverBand(bottom: number, top: number, materials: CasingMaterials): THREE.Group {
  const group = new THREE.Group();
  const left = OPENING.left + 0.005, right = OPENING.right - 0.005;
  // The backing plate sits inside the firebox liner, so it never shares a face with the side, floor or ceiling plates.
  const gap = 0.002;
  const backBottom = Math.max(bottom, OPENING.bottom + LINER + gap), backTop = Math.min(top, OPENING.top - LINER - gap);
  group.add(createMetalBlockBetween(v3(OPENING.left + LINER + gap, backBottom, -0.02), v3(OPENING.right - LINER - gap, backTop, -0.012), materials.blackMetal, 0.002));
  const count = 4;
  const pitch = (top - bottom) / count;
  for (let i = 0; i < count; i++) {
    const slat = createMetalBlock(v3(0, bottom + pitch * (i + 0.5), 0.004), v3(right - left - 0.04, pitch * 0.72, 0.004), materials.blackMetal, 0.0018);
    slat.rotation.x = -0.55;
    group.add(slat);
  }
  return group;
}

const ROPE_GASKET = new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(0.012, 0.011, 0.01), roughness: 1 });

/**
 * Seals the doors like a real stove: a rope gasket where each door meets the
 * frame, and a strip over the seam between the two doors.
 */
function buildDoorSeals(doors: readonly { left: number; right: number }[], bottom: number, top: number, materials: CasingMaterials): THREE.Group {
  const group = new THREE.Group();
  const rope = 0.01;
  const z0 = 0.002, z1 = 0.018;
  for (const door of doors) {
    group.add(createMetalBlockBetween(v3(door.left - rope / 2, bottom - rope / 2, z0), v3(door.right + rope / 2, bottom + rope / 2, z1), ROPE_GASKET, 0.004));
    group.add(createMetalBlockBetween(v3(door.left - rope / 2, top - rope / 2, z0), v3(door.right + rope / 2, top + rope / 2, z1), ROPE_GASKET, 0.004));
    group.add(createMetalBlockBetween(v3(door.left - rope / 2, bottom, z0), v3(door.left + rope / 2, top, z1), ROPE_GASKET, 0.004));
    group.add(createMetalBlockBetween(v3(door.right - rope / 2, bottom, z0), v3(door.right + rope / 2, top, z1), ROPE_GASKET, 0.004));
  }
  group.add(createMetalBlockBetween(v3(-0.014, bottom, 0.03), v3(0.014, top, 0.038), materials.blackMetal, 0.003));
  return group;
}

/** Black metal insert: surround frame, two glazed doors, grilles and the gold hardware. */
export function buildMetalInsert(materials: CasingMaterials): THREE.Group {
  const group = new THREE.Group();
  const m = materials.blackMetal;
  const outer = FRAME.side;
  const zFront = 0.014;
  group.add(createMetalBlockBetween(v3(OPENING.left - outer, OPENING.top, 0), v3(OPENING.right + outer, FRAME.top, zFront), m, 0.006));
  group.add(createMetalBlockBetween(v3(OPENING.left - outer, FRAME.bottom, 0), v3(OPENING.right + outer, OPENING.bottom + 0.006, zFront), m, 0.006));
  group.add(createMetalBlockBetween(v3(OPENING.left - outer, OPENING.bottom, 0), v3(OPENING.left + 0.005, OPENING.top, zFront), m, 0.006));
  group.add(createMetalBlockBetween(v3(OPENING.right - 0.005, OPENING.bottom, 0), v3(OPENING.right + outer, OPENING.top, zFront), m, 0.006));

  const grilleLow = { bottom: OPENING.bottom, top: OPENING.bottom + 0.095 };
  const grilleHigh = { bottom: OPENING.top - 0.075, top: OPENING.top };
  group.add(buildLouverBand(grilleLow.bottom, grilleLow.top, materials));
  group.add(buildLouverBand(grilleHigh.bottom, grilleHigh.top, materials));
  group.add(createMetalBlockBetween(v3(OPENING.left, grilleLow.top - 0.008, 0), v3(OPENING.right, grilleLow.top, zFront + 0.004), m, 0.003));
  group.add(createMetalBlockBetween(v3(OPENING.left, grilleHigh.bottom, 0), v3(OPENING.right, grilleHigh.bottom + 0.008, zFront + 0.004), m, 0.003));

  const doorBottom = grilleLow.top, doorTop = grilleHigh.bottom;
  const rail = 0.032;
  const z0 = 0.012, z1 = 0.032;
  const doors = [
    { left: OPENING.left + 0.005, right: -0.002 },
    { left: 0.002, right: OPENING.right - 0.005 },
  ];
  for (const door of doors) {
    group.add(createMetalBlockBetween(v3(door.left, doorBottom, z0), v3(door.right, doorBottom + rail, z1), m, 0.004));
    group.add(createMetalBlockBetween(v3(door.left, doorTop - rail, z0), v3(door.right, doorTop, z1), m, 0.004));
    group.add(createMetalBlockBetween(v3(door.left, doorBottom + rail, z0), v3(door.left + rail, doorTop - rail, z1), m, 0.004));
    group.add(createMetalBlockBetween(v3(door.right - rail, doorBottom + rail, z0), v3(door.right, doorTop - rail, z1), m, 0.004));
    const glassWidth = door.right - door.left - 2 * rail + 0.01;
    const glassHeight = doorTop - doorBottom - 2 * rail + 0.01;
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(glassWidth, glassHeight), materials.glass);
    glass.position.set((door.left + door.right) / 2, (doorBottom + doorTop) / 2, 0.02);
    glass.renderOrder = 100;
    group.add(glass);
  }
  group.add(buildDoorSeals(doors, doorBottom, doorTop, materials));
  group.add(buildDoorHandle(-0.045, materials));
  group.add(buildDoorHandle(0.045, materials));
  group.add(buildFanHandle(materials));
  return group;
}
