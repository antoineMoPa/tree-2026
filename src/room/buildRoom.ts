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
/** How far the chair rail stands out of the wall: what hides in front of a wall must clear it. */
export const CHAIR_RAIL_DEPTH = 0.03;
const BASEBOARD_HEIGHT = 0.17;
const BASEBOARD_DEPTH = 0.018;
/** The floor and what lies on it stop here, just under the baseboard: the wall turns see-through in the zoom. */
export const FLOOR_WALL_GAP = BASEBOARD_DEPTH - 0.001;
const PANEL_TARGET_WIDTH = 0.72;

function buildFloorMesh(layout: RoomLayout): Mesh {
  const textures = paintFloorTextures();
  const width = layout.width - FLOOR_WALL_GAP, depth = layout.depth - FLOOR_WALL_GAP;
  const geometry = new PlaneGeometry(width, depth);
  geometry.rotateX(-Math.PI / 2);
  const repeat = new Vector2(width / textures.tileWidth, depth / textures.tileLength);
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
  floor.position.set(layout.leftWallX + FLOOR_WALL_GAP + width / 2, 0, layout.backWallZ + FLOOR_WALL_GAP + depth / 2);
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

/** How a wall's end meets the next wall: an inside corner (room corner), an outside corner (chimney breast), or nothing. */
export type CornerKind = 'inside' | 'outside' | 'none';

/** Corners at the wall's local -x (start) and +x (end) ends. */
export interface WallCorners {
  start: CornerKind;
  end: CornerKind;
}

/**
 * Cuts a molding's corner end at 45° so two runs meet on the diagonal instead of overlapping
 * (overlapping tops z-fight). Inside corners slant back by the molding's depth; outside corners
 * reach forward by it, around the corner.
 */
function miterMoldingEnd(box: BufferGeometry, cornerX: number, side: -1 | 1, kind: CornerKind): void {
  if (kind === 'none') return;
  const direction = kind === 'inside' ? -1 : 1;
  const positions = box.getAttribute('position');
  for (let i = 0; i < positions.count; i++) {
    if (Math.abs(positions.getX(i) - cornerX) > 1e-6) continue;
    positions.setX(i, cornerX + direction * side * positions.getZ(i));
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

/** Which moldings a wall carries. A chimney breast's front has no wainscot: no chair rail, no panels. */
export interface WallTrimOptions {
  wainscot: boolean;
}

/** Baseboard, chair rail, crown and boxed panel moldings along one wall (local x axis). */
export function buildTrimGeometry(length: number, wallHeight: number, corners: WallCorners, options: WallTrimOptions): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const addBox = (width: number, height: number, depth: number, x: number, y: number, wrapsOutsideCorners = true): void => {
    const box = new BoxGeometry(width, height, depth);
    box.translate(x, y, depth / 2);
    if (width === length) {
      // A molding the next wall lacks stops square at an outside corner.
      const cornerKind = (kind: CornerKind): CornerKind => (kind === 'outside' && !wrapsOutsideCorners ? 'none' : kind);
      miterMoldingEnd(box, -length / 2, -1, cornerKind(corners.start));
      miterMoldingEnd(box, length / 2, 1, cornerKind(corners.end));
    }
    parts.push(box.toNonIndexed());
  };
  // Baseboard with a small cap bead.
  addBox(length, BASEBOARD_HEIGHT, BASEBOARD_DEPTH, 0, BASEBOARD_HEIGHT / 2);
  addBox(length, 0.014, 0.024, 0, BASEBOARD_HEIGHT);
  // Crown molding (stepped).
  addBox(length, 0.09, 0.03, 0, wallHeight - 0.045);
  addBox(length, 0.04, 0.06, 0, wallHeight - 0.11);
  if (options.wainscot) {
    // Chair rail: it only continues around an outside corner if the next wall has wainscot too.
    addBox(length, 0.05, 0.022, 0, WAINSCOT_HEIGHT, false);
    addBox(length, 0.016, CHAIR_RAIL_DEPTH, 0, WAINSCOT_HEIGHT + 0.022, false);
    parts.push(...buildPanelFrames(length));
  }
  const merged = mergeGeometries(parts);
  if (!merged) throw new Error('trim merge failed');
  return merged;
}

/** Raised panel frames between baseboard and chair rail. */
function buildPanelFrames(length: number): BufferGeometry[] {
  const parts: BufferGeometry[] = [];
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
  return parts;
}

export interface WallMaterials {
  plaster: MeshStandardMaterial;
  trim: MeshStandardMaterial;
  wainscot: MeshStandardMaterial;
}

/** Plaster and wainscot texture tiles, in meters: the same grain on every wall, whatever its size. */
const PLASTER_TILE_METERS = new Vector2(7 / 3, (3.1 - WAINSCOT_HEIGHT) / 1.5);
const WAINSCOT_TILE_METERS = new Vector2(7 / 6, WAINSCOT_HEIGHT);
let plasterTexture: CanvasTexture | null = null;

/** Painted once; each wall clones it to set its own repeat. */
function paintSharedPlasterTexture(): CanvasTexture {
  plasterTexture ??= paintPlasterTexture();
  return plasterTexture;
}

/** Wall materials whose textures tile at the room's scale on a surface of the given UV span, in meters. */
export function createWallMaterials(uvSpan: { plaster: Vector2; wainscot: Vector2 }): WallMaterials {
  const plasterMap = paintSharedPlasterTexture().clone();
  plasterMap.repeat.set(uvSpan.plaster.x / PLASTER_TILE_METERS.x, uvSpan.plaster.y / PLASTER_TILE_METERS.y);
  const plaster = new MeshStandardMaterial({
    color: new Color('#c4b499'),
    map: plasterMap,
    bumpMap: plasterMap,
    bumpScale: 0.6,
    roughness: 0.93,
  });
  const wainscotMap = paintSharedPlasterTexture().clone();
  wainscotMap.repeat.set(uvSpan.wainscot.x / WAINSCOT_TILE_METERS.x, uvSpan.wainscot.y / WAINSCOT_TILE_METERS.y);
  const wainscot = new MeshStandardMaterial({ color: new Color('#e9e3d6'), map: wainscotMap, roughness: 0.55 });
  const trim = new MeshStandardMaterial({ color: new Color('#efe9dd'), roughness: 0.45 });
  return { plaster, trim, wainscot };
}

/** Materials for a plain rectangular wall of this length: textures stretch over its 0..1 UVs. */
export function createWallMaterialsForLength(length: number, wallHeight: number): WallMaterials {
  return createWallMaterials({
    plaster: new Vector2(length, wallHeight - WAINSCOT_HEIGHT),
    wainscot: new Vector2(length, WAINSCOT_HEIGHT),
  });
}

/** Plaster above the chair rail, painted wainscot below it, and all the moldings. Local +z faces the room. */
export function buildWall(length: number, corners: WallCorners, layout: RoomLayout, materials: WallMaterials): Group {
  const wall = new Group();
  const upper = new Mesh(buildWallPlane(length, layout.wallHeight - WAINSCOT_HEIGHT), materials.plaster);
  upper.position.y = WAINSCOT_HEIGHT;
  const lower = new Mesh(buildWallPlane(length, WAINSCOT_HEIGHT), materials.wainscot);
  const trimMesh = new Mesh(buildTrimGeometry(length, layout.wallHeight, corners, { wainscot: true }), materials.trim);
  for (const mesh of [upper, lower, trimMesh]) {
    mesh.receiveShadow = true;
    wall.add(mesh);
  }
  trimMesh.castShadow = true;
  return wall;
}

function buildWalls(layout: RoomLayout): Group {
  const walls = new Group();
  // The back wall meets the corner at its local -x end; the left wall (turned +90°) at its local +x end.
  const back = buildWall(layout.width, { start: 'inside', end: 'none' }, layout, createWallMaterialsForLength(layout.width, layout.wallHeight));
  back.position.set(layout.leftWallX + layout.width / 2, 0, layout.backWallZ);
  const left = buildWall(layout.depth, { start: 'none', end: 'inside' }, layout, createWallMaterialsForLength(layout.depth, layout.wallHeight));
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

export function buildRoom(layout: RoomLayout = DEFAULT_ROOM_LAYOUT): { group: Group; walls: Group } {
  const room = new Group();
  const walls = buildWalls(layout);
  room.add(buildFloorMesh(layout), walls);
  room.name = 'room';
  return { group: room, walls };
}
