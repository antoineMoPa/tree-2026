import * as THREE from 'three';
import { createBoxFactory, createCylinderFactory, createDeformedFactory, createLatheFactory, createSphereFactory, createTorusFactory, createTubeFactory } from '../geometry';
import { createGlowMaterial, createGlowPool, createMetalMaterial, createStripeTexture, createSurfaceMaterial } from '../materials';
import { combineReliefs, createFacetRelief, createFluteRelief, createNoiseRelief, createRingRelief, createRivetRelief, createWoodGrainRelief } from '../relief';
import type { PartKit } from '../parts';
import type { Rng } from '../rng';
import { defineAsset } from '../types';
import { STANDARD_HOOK_DROP, addStandardHook } from './hooks';

export type CarouselParams = {
  seed: number; radius: number; horses: number; colorA: string; colorB: string; stripes: number; spinSpeed: number; bulbs: boolean; hook: boolean;
};

const HORSE_COATS = ['#f2ede2', '#2a211c', '#c9a46a', '#8a5a36', '#d9d2c4'] as const;
const SADDLES = ['#b3122e', '#1c56c8', '#1f5a34', '#c9a24a', '#7a2848'] as const;

/** A low-poly galloping carousel horse, about 3 cm long (1.5 m at 1:48), facing +x. */
function addHorse(kit: PartKit, parent: THREE.Object3D, rng: Rng, gold: THREE.Material) {
  const coat = createSurfaceMaterial(rng.pick(HORSE_COATS), 0.35, 0, {});
  const saddle = createSurfaceMaterial(rng.pick(SADDLES), 0.3);
  const mane = createSurfaceMaterial(rng.pick(['#2a211c', '#e8e1d0', '#c9a24a']), 0.6);
  const paint = combineReliefs(createNoiseRelief(0.006, 12));
  const h = new THREE.Group();
  parent.add(h);
  kit.addPart(h, createDeformedFactory(createCylinderFactory({ radiusTop: 0.42, radiusBottom: 0.38, height: 2.0, lowRadial: 7, relief: paint }),
    (p) => { p.z *= 0.85; }), coat, { name: 'horse_body', rotation: [0, 0, Math.PI / 2] });
  kit.addPart(h, createSphereFactory(0.42, 7, 5, paint), coat, { name: 'horse_chest', position: [0.95, 0.02, 0], scale: [1, 1, 0.85] });
  kit.addPart(h, createSphereFactory(0.4, 7, 5, paint), coat, { name: 'horse_rump', position: [-0.95, 0.02, 0], scale: [1, 1, 0.85] });
  kit.addPart(h, createCylinderFactory({ radiusTop: 0.17, radiusBottom: 0.3, height: 1.1, lowRadial: 6, relief: paint }), coat,
    { name: 'horse_neck', position: [1.3, 0.6, 0], rotation: [0, 0, -0.55] });
  kit.addPart(h, createDeformedFactory(createCylinderFactory({ radiusTop: 0.13, radiusBottom: 0.2, height: 0.75, lowRadial: 6, relief: paint }),
    (p) => { p.z *= 0.8; }), coat, { name: 'horse_head', position: [1.78, 1.02, 0], rotation: [0, 0, -2.0] });
  kit.addPart(h, createBoxFactory(1.0, 0.18, 0.08, createNoiseRelief(0.02, 10)), mane, { name: 'mane', position: [1.22, 0.82, 0], rotation: [0, 0, -0.95] });
  kit.addPart(h, createBoxFactory(0.08, 0.12, 0.2), mane, { name: 'ear', position: [1.62, 1.33, 0] });
  // Gallop: front legs tucked forward, back legs stretched.
  const legs: [number, number, number, number][] = [[0.8, 0.18, -0.6, -0.9], [0.8, -0.18, -0.2, -1.4], [-0.85, 0.18, 0.7, 0], [-0.85, -0.18, 0.5, 0]];
  for (const [x, z, swing, knee] of legs) {
    const hip = new THREE.Group();
    hip.position.set(x, -0.25, z);
    hip.rotation.z = swing;
    h.add(hip);
    kit.addPart(hip, createCylinderFactory({ radiusTop: 0.11, radiusBottom: 0.07, height: 0.6, lowRadial: 5, relief: paint }), coat, { position: [0, -0.3, 0] });
    const shin = new THREE.Group();
    shin.position.y = -0.58;
    shin.rotation.z = knee;
    hip.add(shin);
    kit.addPart(shin, createCylinderFactory({ radiusTop: 0.06, radiusBottom: 0.06, height: 0.5, lowRadial: 5 }), coat, { position: [0, -0.25, 0] });
    kit.addPart(shin, createCylinderFactory({ radiusTop: 0.07, radiusBottom: 0.09, height: 0.1, lowRadial: 6 }), gold, { position: [0, -0.52, 0] });
  }
  kit.addPart(h, createLatheFactory([new THREE.Vector2(0, -0.9), new THREE.Vector2(0.12, -0.5), new THREE.Vector2(0.1, 0)], 5,
    createNoiseRelief(0.03, 14)), mane, { name: 'tail', position: [-1.3, 0.1, 0], rotation: [0, 0, -0.5] });
  kit.addPart(h, createBoxFactory(0.7, 0.1, 0.9, createRivetRelief(0.15, 0.03, 0.01)), saddle, { name: 'saddle', position: [-0.05, 0.42, 0] });
  kit.addPart(h, createBoxFactory(0.08, 0.4, 0.82), saddle, { name: 'saddle_flap', position: [-0.05, 0.2, 0] });
  return h;
}

export function buildCarousel(kit: PartKit, root: THREE.Object3D, rng: Rng, p: CarouselParams, withLights: boolean) {
  const R = p.radius;
  const deckH = 0.9, canopyY = deckH + R * 0.95;
  const gold = createMetalMaterial('#d4a94f', 0.28);
  const red = createSurfaceMaterial(p.colorA, 0.45);
  const wood = createSurfaceMaterial('#8a5a36', 0.7);
  const stripes = createSurfaceMaterial('#ffffff', 0.5, 0, { map: createStripeTexture([p.colorA, p.colorB], p.stripes * 2) });

  // Static base.
  kit.addPart(root, createCylinderFactory({ radiusTop: R * 1.04, radiusBottom: R * 1.08, height: 0.5, lowRadial: 20,
    relief: createRivetRelief(0.6, 0.08, 0.03) }), red, { name: 'base_ring', position: [0, 0.25, 0] });

  const rotor = new THREE.Group();
  rotor.name = 'carousel_rotor';
  root.add(rotor);
  kit.addPart(rotor, createCylinderFactory({ radiusTop: R, radiusBottom: R, height: 0.4, lowRadial: 20, relief: createWoodGrainRelief('x', 0.01) }),
    wood, { name: 'deck', position: [0, deckH - 0.2, 0] });
  kit.addPart(rotor, createCylinderFactory({ radiusTop: R * 0.16, radiusBottom: R * 0.18, height: canopyY - deckH, lowRadial: 8,
    relief: createFluteRelief(8, 0.05) }), stripes, { name: 'center_column', position: [0, (deckH + canopyY) / 2, 0] });

  // Canopy: striped tent roof with creased seams, scalloped valance and finial.
  const canopy = createLatheFactory([
    new THREE.Vector2(R * 1.1, 0), new THREE.Vector2(R * 0.85, R * 0.12), new THREE.Vector2(R * 0.5, R * 0.3),
    new THREE.Vector2(R * 0.18, R * 0.45), new THREE.Vector2(0.01, R * 0.52),
  ], p.stripes * 2, createFacetRelief(p.stripes * 2, 0.06));
  kit.addPart(rotor, canopy, stripes, { name: 'canopy', position: [0, canopyY, 0] });
  const valance = createDeformedFactory(
    createCylinderFactory({ radiusTop: R * 1.1, radiusBottom: R * 1.1, height: 1.1, lowRadial: p.stripes * 8, openEnded: true, relief: createNoiseRelief(0.01, 6) }),
    (q) => {
      // Scallop the hem; scale linearly with depth so the low and high meshes keep the same surface.
      if (q.y < 0) q.y += 0.45 * Math.abs(Math.sin(Math.atan2(q.z, q.x) * p.stripes)) * (-q.y / 0.55);
    },
  );
  kit.addPart(rotor, valance, stripes, { name: 'valance', position: [0, canopyY - 0.5, 0] });
  kit.addPart(rotor, createCylinderFactory({ radiusTop: R * 1.12, radiusBottom: R * 1.12, height: 0.18, lowRadial: 24, openEnded: false,
    relief: createRingRelief(0.06, 0.02) }), gold, { name: 'canopy_trim', position: [0, canopyY + 0.05, 0] });
  kit.addPart(rotor, createSphereFactory(0.45, 8, 6), gold, { name: 'finial', position: [0, canopyY + R * 0.52 + 0.3, 0] });
  if (p.hook) {
    // Hanging point for the tree: an eye ring on the finial plus the standard hook. Both stay still while the rotor spins.
    const finialTop = canopyY + R * 0.52 + 0.75;
    kit.addPart(root, createTorusFactory(0.32, 0.07, 5, 12), gold, { name: 'hanger_eye', position: [0, finialTop + 0.28, 0], rotation: [0, Math.PI / 2, 0] });
    const hook = new THREE.Group();
    hook.position.set(-0.35, finialTop + 0.6 + STANDARD_HOOK_DROP - 0.05, 0);
    root.add(hook);
    addStandardHook(kit, hook);
  }

  const horses: { group: THREE.Group; phase: number }[] = [];
  for (let i = 0; i < p.horses; i++) {
    const a = (i / p.horses) * Math.PI * 2;
    const ring = i % 2 === 0 ? 0.72 : 0.5;
    const holder = new THREE.Group();
    holder.position.set(Math.cos(a) * R * ring, 0, Math.sin(a) * R * ring);
    holder.rotation.y = -a - Math.PI / 2; // facing along the direction of travel
    rotor.add(holder);
    const pole = new THREE.CatmullRomCurve3([new THREE.Vector3(0, deckH, 0), new THREE.Vector3(0, canopyY - 0.6, 0)]);
    kit.addPart(holder, createTubeFactory(pole, 1, 0.07, 6, false, createRingRelief(0.25, 0.02, 2)), gold, { name: 'brass_pole' });
    const horse = addHorse(kit, holder, rng, gold);
    horse.name = 'carousel_horse';
    horse.position.y = deckH + 2.2;
    horse.position.x = -0.15;
    horses.push({ group: horse, phase: rng.range(0, Math.PI * 2) });
  }

  const bulbs: THREE.MeshStandardMaterial[] = [];
  if (p.bulbs) {
    const count = p.stripes * 2;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const mat = createGlowMaterial('#ffd9a0', 3);
      bulbs.push(mat);
      kit.addPart(rotor, createSphereFactory(0.14, 6, 4), mat,
        { name: 'rim_bulb', position: [Math.cos(a) * R * 1.13, canopyY - 0.2, Math.sin(a) * R * 1.13], castShadow: false });
    }
    const pool = createGlowPool('#ffcf8a', R * 1.6, 0.25);
    pool.position.y = 0.04;
    root.add(pool);
  }
  if (withLights) {
    const light = new THREE.PointLight('#ffcf8a', 60, R * 3, 2);
    light.position.set(0, canopyY - 0.8, 0);
    rotor.add(light);
  }
  return {
    animate: (time: number, delta: number) => {
      rotor.rotation.y -= delta * p.spinSpeed;
      for (const h of horses) h.group.position.y = deckH + 2.2 + Math.sin(time * 2.4 + h.phase) * 0.55;
      bulbs.forEach((m, i) => { m.emissiveIntensity = (Math.floor(time * 3) + i) % 3 === 0 ? 1.2 : 3; });
    },
  };
}

export const carouselAsset = defineAsset<CarouselParams>({
  id: 'carousel',
  label: 'Carousel',
  scaleNote: '1:48 carousel: 18 cm wide ≈ 8.6 m real',
  defaults: { seed: 8, radius: 9, horses: 8, colorA: '#b3122e', colorB: '#f2ede2', stripes: 8, spinSpeed: 0.35, bulbs: true, hook: true },
  params: [
    { key: 'radius', label: 'Radius (cm)', kind: 'number', min: 5, max: 14, step: 0.5 },
    { key: 'horses', label: 'Horses', kind: 'number', min: 3, max: 14, step: 1 },
    { key: 'colorA', label: 'Stripe A', kind: 'color' },
    { key: 'colorB', label: 'Stripe B', kind: 'color' },
    { key: 'stripes', label: 'Stripes', kind: 'number', min: 4, max: 14, step: 1 },
    { key: 'spinSpeed', label: 'Spin (rad/s)', kind: 'number', min: 0, max: 2, step: 0.05 },
    { key: 'bulbs', label: 'Rim bulbs', kind: 'boolean' },
    { key: 'hook', label: 'Tree hook', kind: 'boolean' },
  ],
  build({ params, rng, kit, inGallery }) {
    return buildCarousel(kit, kit.root, rng, params, !inGallery);
  },
});
