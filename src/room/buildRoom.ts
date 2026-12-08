import {
  BoxGeometry,
  BufferGeometry,
  ExtrudeGeometry,
  Path,
  Shape,
  CanvasTexture,
  Color,
  Group,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Vector2,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createCanvas } from '../noise';
import { paintFloorTextures, paintPlasterTexture } from './paintRoomTextures';

export interface RoomLayout {
  /** z of the back wall (tree faces +z). */
  backWallZ: number;
  /** x of the left wall. */
  leftWallX: number;
  wallHeight: number;
  width: number;
  depth: number;
}

export const DEFAULT_ROOM_LAYOUT: RoomLayout = {
  // The tree stands at the origin, tucked into this corner.
  backWallZ: -0.72,
  leftWallX: -0.72,
  wallHeight: 3.1,
  width: 7,
  depth: 7,
};

const WAINSCOT_HEIGHT = 0.92;
const BASEBOARD_HEIGHT = 0.17;
const PANEL_TARGET_WIDTH = 0.72;

function buildFloorMesh(layout: RoomLayout): Mesh {
  const textures = paintFloorTextures();
  const geometry = new PlaneGeometry(layout.width, layout.depth);
  geometry.rotateX(-Math.PI / 2);
  const repeat = new Vector2(layout.width / textures.tileWidth, layout.depth / textures.tileLength);
  for (const texture of [textures.color, textures.roughness, textures.bump]) texture.repeat.copy(repeat);
  const material = new MeshStandardMaterial({
    map: textures.color,
    roughnessMap: textures.roughness,
    roughness: 1,
    bumpMap: textures.bump,
    bumpScale: 1.2,
    metalness: 0,
  });
  const floor = new Mesh(geometry, material);
  floor.position.set(layout.leftWallX + layout.width / 2, 0, layout.backWallZ + layout.depth / 2);
  floor.receiveShadow = true;
  floor.name = 'floor';
  return floor;
}

/** Wall plane, local +z facing into the room, origin at bottom-center. */
function buildWallPlane(length: number, height: number): PlaneGeometry {
  const geometry = new PlaneGeometry(length, height);
  geometry.translate(0, height / 2, 0);
  return geometry;
}

/**
 * Cuts a molding's corner end at 45°: the end that touched the corner line slants back by its depth,
 * so two runs meet on the diagonal instead of overlapping (overlapping tops z-fight).
 */
function miterMoldingEnd(box: BufferGeometry, cornerX: number, side: -1 | 1): void {
  const positions = box.getAttribute('position');
  for (let i = 0; i < positions.count; i++) {
    if (Math.abs(positions.getX(i) - cornerX) > 1e-6) continue;
    positions.setX(i, cornerX - side * positions.getZ(i));
  }
  positions.needsUpdate = true;
}

/**
 * One picture-frame molding, centred on the origin, back on z = 0: a rectangle with a rectangular
 * hole, extruded with a small bevel. One outline means the corners are true miters, and the bevel
 * gives the rounded molding profile.
 */
function buildPanelFrameGeometry(outerWidth: number, outerHeight: number, rail: number, depth: number): BufferGeometry {
  const bevel = 0.004;
  // The bevel grows the outline by `bevel` on every edge: draw it that much smaller.
  const halfWidth = outerWidth / 2 - bevel;
  const halfHeight = outerHeight / 2 - bevel;
  const innerHalfWidth = outerWidth / 2 - rail + bevel;
  const innerHalfHeight = outerHeight / 2 - rail + bevel;
  const outline = new Shape();
  outline.moveTo(-halfWidth, -halfHeight);
  outline.lineTo(halfWidth, -halfHeight);
  outline.lineTo(halfWidth, halfHeight);
  outline.lineTo(-halfWidth, halfHeight);
  outline.lineTo(-halfWidth, -halfHeight);
  const hole = new Path();
  hole.moveTo(-innerHalfWidth, -innerHalfHeight);
  hole.lineTo(-innerHalfWidth, innerHalfHeight);
  hole.lineTo(innerHalfWidth, innerHalfHeight);
  hole.lineTo(innerHalfWidth, -innerHalfHeight);
  hole.lineTo(-innerHalfWidth, -innerHalfHeight);
  outline.holes.push(hole);
  const geometry = new ExtrudeGeometry(outline, {
    depth: depth - 2 * bevel,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
  });
  // Extrusion spans -bevel .. depth - bevel: set the back flat on the wall.
  geometry.translate(0, 0, bevel);
  return geometry;
}

/**
 * Baseboard, chair rail, crown and boxed panel moldings along one wall (local x axis).
 * `cornerSide`: which end of the wall (-1: local -x, 1: local +x) meets the room's inside corner.
 */
function buildTrimGeometry(length: number, wallHeight: number, cornerSide: -1 | 1): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const cornerX = (cornerSide * length) / 2;
  const addBox = (width: number, height: number, depth: number, x: number, y: number): void => {
    const box = new BoxGeometry(width, height, depth);
    box.translate(x, y, depth / 2);
    if (width === length) miterMoldingEnd(box, cornerX, cornerSide);
    parts.push(box.toNonIndexed());
  };
  // Baseboard with a small cap bead.
  addBox(length, BASEBOARD_HEIGHT, 0.018, 0, BASEBOARD_HEIGHT / 2);
  addBox(length, 0.014, 0.024, 0, BASEBOARD_HEIGHT);
  // Chair rail.
  addBox(length, 0.05, 0.022, 0, WAINSCOT_HEIGHT);
  addBox(length, 0.016, 0.03, 0, WAINSCOT_HEIGHT + 0.022);
  // Crown molding (stepped).
  addBox(length, 0.09, 0.03, 0, wallHeight - 0.045);
  addBox(length, 0.04, 0.06, 0, wallHeight - 0.11);

  // Raised panel frames between baseboard and chair rail.
  const panelCount = Math.max(1, Math.round(length / PANEL_TARGET_WIDTH));
  const gutter = 0.09;
  const panelWidth = (length - gutter * (panelCount + 1)) / panelCount;
  const bottom = BASEBOARD_HEIGHT + 0.09;
  const top = WAINSCOT_HEIGHT - 0.1;
  const panelHeight = top - bottom;
  const stile = 0.022;
  const depth = 0.012;
  const frame = buildPanelFrameGeometry(panelWidth + stile, panelHeight + stile, stile, depth);
  for (let i = 0; i < panelCount; i++) {
    const centerX = -length / 2 + gutter + panelWidth / 2 + i * (panelWidth + gutter);
    parts.push(frame.clone().translate(centerX, bottom + panelHeight / 2, 0));
  }
  const merged = mergeGeometries(parts);
  if (!merged) throw new Error('trim merge failed');
  return merged;
}

function buildWall(length: number, cornerSide: -1 | 1, layout: RoomLayout, plaster: MeshStandardMaterial, trim: MeshStandardMaterial, wainscot: MeshStandardMaterial): Group {
  const wall = new Group();
  const upper = new Mesh(buildWallPlane(length, layout.wallHeight - WAINSCOT_HEIGHT), plaster);
  upper.position.y = WAINSCOT_HEIGHT;
  const lower = new Mesh(buildWallPlane(length, WAINSCOT_HEIGHT), wainscot);
  const trimMesh = new Mesh(buildTrimGeometry(length, layout.wallHeight, cornerSide), trim);
  for (const mesh of [upper, lower, trimMesh]) {
    mesh.receiveShadow = true;
    wall.add(mesh);
  }
  trimMesh.castShadow = true;
  return wall;
}

function buildWalls(layout: RoomLayout): Group {
  const plasterTexture = paintPlasterTexture();
  plasterTexture.repeat.set(3, 1.5);
  const plaster = new MeshStandardMaterial({
    color: new Color('#c4b499'),
    map: plasterTexture,
    bumpMap: plasterTexture,
    bumpScale: 0.6,
    roughness: 0.93,
  });
  const wainscotTexture = plasterTexture.clone();
  wainscotTexture.repeat.set(6, 1);
  const wainscot = new MeshStandardMaterial({ color: new Color('#e9e3d6'), map: wainscotTexture, roughness: 0.55 });
  const trim = new MeshStandardMaterial({ color: new Color('#efe9dd'), roughness: 0.45 });

  const walls = new Group();
  // The back wall meets the corner at its local -x end; the left wall (turned +90°) at its local +x end.
  const back = buildWall(layout.width, -1, layout, plaster, trim, wainscot);
  back.position.set(layout.leftWallX + layout.width / 2, 0, layout.backWallZ);
  const left = buildWall(layout.depth, 1, layout, plaster, trim, wainscot);
  left.rotation.y = Math.PI / 2;
  left.position.set(layout.leftWallX, 0, layout.backWallZ + layout.depth / 2);
  walls.add(back, left);
  walls.name = 'walls';
  return walls;
}

/** Plain cast-iron stand bowl: structural, not a decoration. */
export function buildTreeStand(): Mesh {
  const profile = [
    new Vector2(0.0, 0.0),
    new Vector2(0.2, 0.0),
    new Vector2(0.215, 0.012),
    new Vector2(0.2, 0.03),
    new Vector2(0.17, 0.13),
    new Vector2(0.155, 0.145),
    new Vector2(0.14, 0.15),
    new Vector2(0.05, 0.155),
    new Vector2(0.0, 0.155),
  ];
  const geometry = new LatheGeometry(profile, 40);
  const material = new MeshStandardMaterial({ color: new Color('#1d221f'), roughness: 0.55, metalness: 0.6 });
  const stand = new Mesh(geometry, material);
  stand.castShadow = true;
  stand.receiveShadow = true;
  stand.name = 'tree-stand';
  return stand;
}

/** Soft darkening under the tree where the spotlight's shadow is too sharp to read as contact. */
export function buildContactShadow(): Mesh {
  const size = 256;
  const { canvas, context } = createCanvas(size, size);
  const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(0,0,0,0.75)');
  gradient.addColorStop(0.45, 'rgba(0,0,0,0.4)');
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, size, size);
  const geometry = new PlaneGeometry(1.9, 1.9);
  geometry.rotateX(-Math.PI / 2);
  const material = new MeshBasicMaterial({ map: new CanvasTexture(canvas), transparent: true, depthWrite: false });
  const shadow = new Mesh(geometry, material);
  shadow.position.y = 0.002;
  shadow.renderOrder = 1;
  shadow.name = 'contact-shadow';
  return shadow;
}

export function buildRoom(layout: RoomLayout = DEFAULT_ROOM_LAYOUT): Group {
  const room = new Group();
  room.add(buildFloorMesh(layout), buildWalls(layout));
  room.name = 'room';
  return room;
}
