import { CustomBlending, Mesh, MeshBasicMaterial, OneFactor, ReverseSubtractEquation, ZeroFactor, type Light, type Material, type Object3D } from 'three';

/**
 * Cameras pick what surrounds the tree and village through three's layers: the walls, or the winter outdoors.
 * Everything else stays on layer 0 and shows in both.
 */
export const ROOM_LAYER = 1;
export const OUTDOORS_LAYER = 2;
/** See-through twins of the walls, for the moment they dissolve. */
export const DISSOLVING_WALLS_LAYER = 3;

export function moveToLayer(root: Object3D, layer: number): void {
  root.traverse((object) => object.layers.set(layer));
}

/**
 * Adds a see-through twin of the walls, on its own layer. Twins, because switching one material between
 * opaque and transparent every frame would also hit the rooms behind the window.
 */
export function buildDissolvingWalls(walls: Object3D): { group: Object3D; fadeWalls(opacity: number): void } {
  const group = walls.clone();
  const materials = new Map<Material, Material>();
  const meshes: Mesh[] = [];
  group.traverse((object) => {
    object.layers.set(DISSOLVING_WALLS_LAYER);
    if (!(object instanceof Mesh)) return;
    const source = object.material as Material;
    let twin = materials.get(source);
    if (!twin) {
      twin = source.clone();
      twin.transparent = true;
      // Blends as usual, but leaves the mark in alpha alone.
      twin.blending = CustomBlending;
      twin.blendSrcAlpha = ZeroFactor;
      twin.blendDstAlpha = OneFactor;
      materials.set(source, twin);
    }
    object.material = twin;
    object.castShadow = false;
    object.renderOrder = -7; // over the sky and the snowfield, under the village's glows
    meshes.push(object);
  });
  // Moldings overlap the wall and each other: depth goes first, so each pixel blends one surface only.
  // That pass also marks the walls' pixels for the air shader: alpha = -1, color untouched.
  const mark = new MeshBasicMaterial({
    transparent: true, blending: CustomBlending, blendSrc: ZeroFactor, blendDst: OneFactor,
    blendEquationAlpha: ReverseSubtractEquation, blendSrcAlpha: OneFactor, blendDstAlpha: ZeroFactor,
  });
  for (const mesh of meshes) {
    const mask = new Mesh(mesh.geometry, mark);
    mask.layers.set(DISSOLVING_WALLS_LAYER);
    mask.renderOrder = -8;
    mesh.add(mask);
  }
  return {
    group,
    fadeWalls(opacity) {
      for (const material of materials.values()) material.opacity = opacity;
    },
  };
}

/** three drops lights a camera's layers leave out, and a different light count means other shader programs. */
export function lightEveryLayer(scene: Object3D): void {
  scene.traverse((object) => {
    if ((object as Light).isLight) object.layers.enableAll();
  });
}
