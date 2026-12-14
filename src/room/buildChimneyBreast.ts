import { Group, Mesh, Path, Shape, ShapeGeometry, Vector2 } from 'three';
import { buildTrimGeometry, buildWall, createWallMaterials, createWallMaterialsForLength, type RoomLayout } from './buildRoom';

export interface ChimneyBreastSpec {
  /** x of the breast's center along the back wall. */
  centerX: number;
  width: number;
  /** How far the breast stands out of the back wall. */
  depth: number;
  /** Hole left in the front face for the firebox, in breast-local meters (x centered, y from the floor). */
  opening: { left: number; right: number; bottom: number; top: number };
}

/** Front face: plaster from floor to crown, with the firebox opening cut out. UVs are in meters. */
function buildBreastFrontFace(spec: ChimneyBreastSpec, wallHeight: number): ShapeGeometry {
  const halfWidth = spec.width / 2;
  const outline = new Shape();
  outline.moveTo(-halfWidth, 0);
  outline.lineTo(halfWidth, 0);
  outline.lineTo(halfWidth, wallHeight);
  outline.lineTo(-halfWidth, wallHeight);
  outline.lineTo(-halfWidth, 0);
  const { left, right, bottom, top } = spec.opening;
  const hole = new Path();
  hole.moveTo(left, bottom);
  hole.lineTo(left, top);
  hole.lineTo(right, top);
  hole.lineTo(right, bottom);
  hole.lineTo(left, bottom);
  outline.holes.push(hole);
  return new ShapeGeometry(outline);
}

/**
 * A chimney breast standing out of the back wall, finished like the room: its sides carry
 * the wainscot, chair rail and panels around from the back wall; its plaster front keeps
 * the baseboard and crown, which wrap the outside corners.
 */
export function buildChimneyBreast(layout: RoomLayout, spec: ChimneyBreastSpec): Group {
  const breast = new Group();
  breast.name = 'chimney-breast';
  const frontZ = layout.backWallZ + spec.depth;
  const halfWidth = spec.width / 2;

  // Meter UVs on the front face: textures repeat once per room tile.
  const frontMaterials = createWallMaterials({ plaster: new Vector2(1, 1), wainscot: new Vector2(1, 1) });
  const front = new Mesh(buildBreastFrontFace(spec, layout.wallHeight), frontMaterials.plaster);
  const frontTrim = new Mesh(buildTrimGeometry(spec.width, layout.wallHeight, { start: 'outside', end: 'outside' }, { wainscot: false }), frontMaterials.trim);
  for (const mesh of [front, frontTrim]) {
    mesh.position.set(spec.centerX, 0, frontZ);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    breast.add(mesh);
  }

  // Sides run from the back wall (inside corner) to the front face (outside corner).
  const sideMaterials = createWallMaterialsForLength(spec.depth, layout.wallHeight);
  // Turned -90°: local +z faces -x and local -x is the back end.
  const left = buildWall(spec.depth, { start: 'inside', end: 'outside' }, layout, sideMaterials);
  left.rotation.y = -Math.PI / 2;
  left.position.set(spec.centerX - halfWidth, 0, layout.backWallZ + spec.depth / 2);
  // Turned +90°: local +z faces +x and local +x is the back end.
  const right = buildWall(spec.depth, { start: 'outside', end: 'inside' }, layout, sideMaterials);
  right.rotation.y = Math.PI / 2;
  right.position.set(spec.centerX + halfWidth, 0, layout.backWallZ + spec.depth / 2);
  for (const side of [left, right]) {
    side.traverse((object) => {
      if (object instanceof Mesh) object.castShadow = true;
    });
    breast.add(side);
  }
  return breast;
}
