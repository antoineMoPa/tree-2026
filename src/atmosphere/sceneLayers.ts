import type { Light, Object3D } from 'three';

/**
 * Cameras pick what surrounds the tree and village through three's layers: the walls, or the winter outdoors.
 * Everything else stays on layer 0 and shows in both.
 */
export const ROOM_LAYER = 1;
export const OUTDOORS_LAYER = 2;

export function moveToLayer(root: Object3D, layer: number): void {
  root.traverse((object) => object.layers.set(layer));
}

/** three drops lights a camera's layers leave out, and a different light count means other shader programs. */
export function lightEveryLayer(scene: Object3D): void {
  scene.traverse((object) => {
    if ((object as Light).isLight) object.layers.enableAll();
  });
}
