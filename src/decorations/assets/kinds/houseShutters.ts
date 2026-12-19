import * as THREE from 'three';
import { createBoxFactory, createStaticFactory, createTubeFactory } from '../geometry';
import { createSurfaceMaterial } from '../materials';
import type { PartKit } from '../parts';
import type { Rng } from '../rng';

/** Shaker shutters: a plain frame around two recessed flat panels, on black strap hinges, held open by an S-shaped hook. Units: cm. */

const FRAME_DEPTH = 0.08;
/** The panels lie this far behind the frame's face. */
const PANEL_RECESS = 0.045;
/** Bar widths as shares of the shutter's size. */
const STILE_SHARE = 0.17;
const TOP_RAIL_SHARE = 0.085, MIDDLE_RAIL_SHARE = 0.05, BOTTOM_RAIL_SHARE = 0.1;
const HINGE_HEIGHTS = [0.42, 0, -0.42] as const;

const HOOK_CURVE = new THREE.CatmullRomCurve3([
  [0.035, 0.07], [0.055, 0.1], [0.025, 0.125], [-0.015, 0.1], [0, 0.045], [0, -0.045], [0.015, -0.1], [-0.025, -0.125], [-0.055, -0.1], [-0.035, -0.07],
].map(([x, y]) => new THREE.Vector3(x, y, 0)));
const HOOK = createTubeFactory(HOOK_CURVE, 18, 0.011, 4);

/** Smooth satin paint; vertex colors carry the panels' shadows. */
export function createShutterPaint(color: string): THREE.MeshStandardMaterial {
  const paint = createSurfaceMaterial(color, 0.6);
  paint.vertexColors = true;
  return paint;
}

/** A recessed panel facing +z, with the frame's shadow around its edge: deepest under the top rail. */
function buildShadedPanel(width: number, height: number): THREE.BufferGeometry {
  const rim = 0.035;
  const panel = new THREE.PlaneGeometry(width, height, 3, 3);
  const position = panel.getAttribute('position');
  const colors: number[] = [];
  for (let i = 0; i < position.count; i++) {
    const column = i % 4, row = Math.floor(i / 4);
    if (column === 1 || column === 2) position.setX(i, (column === 1 ? -1 : 1) * (width / 2 - rim));
    if (row === 1) position.setY(i, height / 2 - rim * 1.6);
    if (row === 2) position.setY(i, -height / 2 + rim);
    const light = row === 0 ? 0.3 : column === 0 || column === 3 ? 0.45 : row === 3 ? 0.65 : 0.9;
    colors.push(light, light, light);
  }
  panel.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return panel;
}

function addPaneledLeaf(kit: PartKit, leaf: THREE.Object3D, width: number, height: number, paint: THREE.Material): void {
  const stile = width * STILE_SHARE;
  const top = height * TOP_RAIL_SHARE, middle = height * MIDDLE_RAIL_SHARE, bottom = height * BOTTOM_RAIL_SHARE;
  const railWidth = width - stile * 2;
  for (const [from, to] of [[bottom - height / 2, -middle / 2], [middle / 2, height / 2 - top]] as const) {
    kit.addPart(leaf, createStaticFactory(() => buildShadedPanel(railWidth, to - from)), paint,
      { name: 'shutter_panel', position: [0, (from + to) / 2, FRAME_DEPTH / 2 - PANEL_RECESS] });
  }
  for (const side of [-1, 1]) {
    kit.addPart(leaf, createBoxFactory(stile, height, FRAME_DEPTH), paint, { name: 'shutter_stile', position: [side * (width - stile) / 2, 0, 0] });
  }
  for (const [barHeight, y] of [[top, (height - top) / 2], [middle, 0], [bottom, (bottom - height) / 2]] as const) {
    kit.addPart(leaf, createBoxFactory(railWidth, barHeight, FRAME_DEPTH), paint, { name: 'shutter_rail', position: [0, y, 0] });
  }
}

/** A pair of open shutters beside a window of `width` × `height`, whose frame bars are `frameBar` wide. The window faces +z. */
export function addShutterPair(kit: PartKit, window: THREE.Object3D, rng: Rng, width: number, height: number, frameBar: number, paint: THREE.Material): void {
  const iron = createSurfaceMaterial('#1a1918', 0.5);
  const leafWidth = width * 0.5, leafHeight = height * 1.05;
  for (const side of [-1, 1]) {
    const leaf = new THREE.Group();
    leaf.position.set(side * (width * 0.75 + frameBar), 0, 0.04);
    leaf.rotation.y = side * rng.range(0, 0.1);
    window.add(leaf);
    addPaneledLeaf(kit, leaf, leafWidth, leafHeight, paint);
    for (const share of HINGE_HEIGHTS) {
      const y = leafHeight * share;
      const x = side * (width / 2 + frameBar * 0.75);
      kit.addPart(window, createBoxFactory(frameBar * 0.95, 0.075, 0.02), iron, { name: 'shutter_hinge', position: [x, y, 0.1], castShadow: false });
      kit.addPart(window, createBoxFactory(0.03, 0.13, 0.04), iron, { name: 'shutter_hinge_pin', position: [x, y, 0.105], castShadow: false });
    }
    // Across the bottom edge near the outer corner, half on the leaf and half on the wall.
    kit.addPart(leaf, HOOK, iron, { name: 'shutter_hook', position: [side * leafWidth * 0.3, -leafHeight / 2, FRAME_DEPTH / 2 + 0.012], castShadow: false });
  }
}
