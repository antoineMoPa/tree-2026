import * as THREE from 'three';
import { createBoxFactory, createCylinderFactory, createSphereFactory, createTorusFactory } from '../geometry';
import { createGlossyMaterial, createGlowMaterial, createSurfaceMaterial } from '../materials';
import type { PartKit } from '../parts';
import type { Rng } from '../rng';

/**
 * Christmas dressing for the village houses, kept light (a few hundred triangles per piece):
 * a fir wreath for the door, a fir swag with bulbs over it, string lights along the front rakes,
 * a door lantern and little snowy firs on the base plate. Units: cm, 1:48.
 */

export interface ChristmasMaterials {
  fir: THREE.Material;
  firDark: THREE.Material;
  berry: THREE.Material;
  ribbon: THREE.Material;
  brass: THREE.Material;
  snow: THREE.Material;
  bulbs: THREE.Material[];
  lanternGlass: THREE.Material;
}

const BULB_COLORS = ['#ff3b30', '#ffc94a', '#3ddc6a', '#3fa4ff', '#ff8a3d'] as const;

export function createChristmasMaterials(snow: THREE.Material, lightColor: THREE.Color): ChristmasMaterials {
  return {
    fir: createSurfaceMaterial('#24502f', 0.85, 0, { flatShading: true }),
    firDark: createSurfaceMaterial('#173822', 0.9, 0, { flatShading: true }),
    berry: createGlossyMaterial('#c0102a', 0.3),
    ribbon: createGlossyMaterial('#b3122e', 0.35, { sheen: 1, sheenColor: new THREE.Color('#ff7a8a') }),
    brass: createSurfaceMaterial('#c9a24a', 0.35, 1),
    snow,
    // Saturated reds carry little luminance: they need more push to bloom like the others.
    bulbs: BULB_COLORS.map((c) => createGlowMaterial(c, c === '#ff3b30' ? 7 : 3.2)),
    lanternGlass: createGlowMaterial(lightColor, 2.6),
  };
}

const SPRIG = createCylinderFactory({ radiusTop: 0, radiusBottom: 0.075, height: 0.26, lowRadial: 4 });
const BERRY = createSphereFactory(0.055, 5, 4);
const BULB = createSphereFactory(0.07, 7, 5);

/** One fir sprig: a thin cone pointing along `direction` from `base`. */
function addSprig(kit: PartKit, parent: THREE.Object3D, base: THREE.Vector3, direction: THREE.Vector3, material: THREE.Material, scale = 1) {
  const mesh = kit.addPart(parent, SPRIG, material, { name: 'fir_sprig', castShadow: false });
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.clone().normalize());
  mesh.position.copy(base).addScaledVector(direction.clone().normalize(), 0.13 * scale);
  mesh.scale.setScalar(scale);
}

/** A fir wreath facing +z, centered on the parent's origin: needles all around a ring, berries, a red bow at the bottom. */
export function addFirWreath(kit: PartKit, parent: THREE.Object3D, rng: Rng, m: ChristmasMaterials, radius = 0.4) {
  const wreath = new THREE.Group();
  parent.add(wreath);
  kit.addPart(wreath, createTorusFactory(radius, radius * 0.22, 6, 18), m.firDark, { name: 'wreath_core' });
  const sprigs = 34;
  for (let i = 0; i < sprigs; i++) {
    const a = (i / sprigs) * Math.PI * 2 + rng.range(-0.08, 0.08);
    const ring = new THREE.Vector3(Math.cos(a), Math.sin(a), 0);
    // Sprigs lean along the ring (all the same way, like bound branches) and out of it.
    const tangent = new THREE.Vector3(-Math.sin(a), Math.cos(a), 0);
    const out = ring.clone().multiplyScalar(rng.range(-0.6, 0.9)).addScaledVector(tangent, 1).add(new THREE.Vector3(0, 0, rng.range(0.1, 0.7)));
    addSprig(kit, wreath, ring.clone().multiplyScalar(radius + rng.range(-0.06, 0.06)), out, i % 3 ? m.fir : m.firDark, rng.range(0.9, 1.3));
  }
  for (let i = 0; i < 7; i++) {
    const a = rng.range(0.2, Math.PI * 2 - 0.2) + Math.PI / 2;
    const r = radius + rng.range(-0.08, 0.08);
    kit.addPart(wreath, BERRY, m.berry, { name: 'berry', position: [Math.cos(a) * r, Math.sin(a) * r, radius * 0.25], castShadow: false });
  }
  // Bow: two loops and two tails, at the bottom.
  for (const side of [-1, 1]) {
    kit.addPart(wreath, createTorusFactory(0.09, 0.035, 4, 8), m.ribbon,
      { name: 'bow_loop', position: [side * 0.1, -radius, radius * 0.3], rotation: [0, 0, side * 0.3], scale: [1.1, 0.7, 1] });
    kit.addPart(wreath, createBoxFactory(0.07, 0.26, 0.015), m.ribbon,
      { name: 'bow_tail', position: [side * 0.06, -radius - 0.16, radius * 0.3], rotation: [0, 0, side * 0.35] });
  }
  kit.addPart(wreath, createBoxFactory(0.08, 0.08, 0.06), m.ribbon, { name: 'bow_knot', position: [0, -radius, radius * 0.32] });
  return wreath;
}

/**
 * A sagging fir swag from `from` to `to` (parent space), with a bulb every few sprigs.
 * With `bulbSpots`, the bulbs' positions go there instead (for a caller that draws all its bulbs as one mesh).
 */
export function addFirSwag(kit: PartKit, parent: THREE.Object3D, rng: Rng, m: ChristmasMaterials, from: THREE.Vector3, to: THREE.Vector3, sag: number,
  bulbSpots?: THREE.Vector3[]) {
  const count = Math.max(6, Math.round(from.distanceTo(to) / 0.09));
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    const p = from.clone().lerp(to, t);
    p.y -= sag * 4 * t * (1 - t);
    const tangent = to.clone().sub(from).normalize();
    const out = tangent.clone().multiplyScalar(rng.pick([-1, 1])).add(new THREE.Vector3(rng.range(-0.6, 0.6), rng.range(-0.8, 0.4), rng.range(0.3, 0.9)));
    addSprig(kit, parent, p, out, i % 2 ? m.fir : m.firDark, rng.range(0.9, 1.25));
    if (i % 4 !== 2) continue;
    if (bulbSpots) bulbSpots.push(new THREE.Vector3(p.x, p.y - 0.08, p.z + 0.1));
    else kit.addPart(parent, BULB, rng.pick(m.bulbs), { name: 'swag_bulb', position: [p.x, p.y - 0.08, p.z + 0.1], castShadow: false });
  }
}

/** One bulb of a string; `index` picks its color. */
export function addBulb(kit: PartKit, parent: THREE.Object3D, m: ChristmasMaterials, position: THREE.Vector3, index: number, scale = 1) {
  kit.addPart(parent, BULB, m.bulbs[index % m.bulbs.length]!, { name: 'string_bulb', position: [position.x, position.y, position.z], scale, castShadow: false });
}

/** Colored bulbs along a straight run (a roof rake), each hanging just under it. */
export function addBulbRun(kit: PartKit, parent: THREE.Object3D, m: ChristmasMaterials, from: THREE.Vector3, to: THREE.Vector3, spacing: number, colorOffset = 0) {
  const count = Math.max(2, Math.round(from.distanceTo(to) / spacing));
  for (let i = 0; i <= count; i++) {
    addBulb(kit, parent, m, from.clone().lerp(to, i / count), i + colorOffset);
  }
}

/** A little lantern on a bracket, its glass glowing. Hangs from the parent's origin on a wall facing +z. */
export function addDoorLantern(kit: PartKit, parent: THREE.Object3D, m: ChristmasMaterials) {
  kit.addPart(parent, createBoxFactory(0.06, 0.06, 0.42), m.brass, { position: [0, 0, 0.21] });
  kit.addPart(parent, createBoxFactory(0.26, 0.05, 0.26), m.brass, { position: [0, -0.06, 0.4] });
  kit.addPart(parent, createBoxFactory(0.2, 0.32, 0.2), m.lanternGlass, { name: 'lantern_glass', position: [0, -0.25, 0.4], castShadow: false });
  kit.addPart(parent, createCylinderFactory({ radiusTop: 0.02, radiusBottom: 0.17, height: 0.14, lowRadial: 4 }), m.brass,
    { position: [0, -0.02, 0.4], rotation: [0, Math.PI / 4, 0] });
  kit.addPart(parent, createBoxFactory(0.24, 0.04, 0.24), m.brass, { position: [0, -0.43, 0.4] });
}

/** A small snowy fir standing on y = 0: three stacked cones with snow caps and a star. */
export function addLittleFir(kit: PartKit, parent: THREE.Object3D, rng: Rng, m: ChristmasMaterials, height: number) {
  const tree = new THREE.Group();
  tree.rotation.y = rng.range(0, Math.PI);
  parent.add(tree);
  kit.addPart(tree, createCylinderFactory({ radiusTop: 0.08, radiusBottom: 0.1, height: height * 0.18, lowRadial: 5 }), createSurfaceMaterial('#4a2e1f', 0.9),
    { position: [0, height * 0.09, 0] });
  const tiers = 3;
  let top = 0;
  for (let i = 0; i < tiers; i++) {
    const f = i / tiers;
    const r = height * 0.36 * (1 - f * 0.55);
    const h = height * 0.42 * (1 - f * 0.25);
    const y = height * (0.15 + f * 0.27);
    kit.addPart(tree, createCylinderFactory({ radiusTop: 0, radiusBottom: r, height: h, lowRadial: 8 }), i % 2 ? m.fir : m.firDark,
      { name: 'little_fir', position: [0, y + h / 2, 0], rotation: [0, i * 0.4, 0] });
    top = y + h;
    kit.addPart(tree, createCylinderFactory({ radiusTop: 0, radiusBottom: r * 0.72, height: h * 0.5, lowRadial: 8 }), m.snow,
      { name: 'little_fir_snow', position: [0, y + h * 0.62, 0], rotation: [0, i * 0.4 + 0.2, 0] });
  }
  kit.addPart(tree, createSphereFactory(0.09, 5, 4), m.bulbs[1]!, { name: 'fir_star', position: [0, top + 0.03, 0], castShadow: false });
  return tree;
}
