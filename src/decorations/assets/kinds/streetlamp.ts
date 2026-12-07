import * as THREE from 'three';
import { createBoxFactory, createCylinderFactory, createLatheFactory, createSphereFactory, createTorusFactory, createTubeFactory } from '../geometry';
import { WARM_LIGHT, createGlowMaterial, createGlowPool, createSnowMaterial, createSurfaceMaterial } from '../materials';
import { combineReliefs, createFluteRelief, createNoiseRelief, createRingRelief, createRivetRelief } from '../relief';
import type { PartKit } from '../parts';
import type { Rng } from '../rng';
import { defineAsset } from '../types';

export type LampParams = {
  seed: number; style: string; height: number; poleColor: string; lightColor: string; intensity: number;
  wreath: boolean; garland: boolean; snow: boolean;
};

/** A four-sided tapered lantern hanging or standing at the origin (bottom of the glass). */
function addLantern(kit: PartKit, parent: THREE.Object3D, metal: THREE.Material, glass: THREE.Material, snow: boolean, s: number) {
  const g = new THREE.Group();
  parent.add(g);
  const h = 0.95 * s;
  kit.addPart(g, createCylinderFactory({ radiusTop: 0.42 * s, radiusBottom: 0.28 * s, height: h, lowRadial: 4, relief: createNoiseRelief(0.004, 20) }),
    glass, { name: 'lantern_glass', position: [0, h / 2, 0], rotation: [0, Math.PI / 4, 0], castShadow: false });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const curve = new THREE.LineCurve3(new THREE.Vector3(Math.cos(a) * 0.3 * s, 0, Math.sin(a) * 0.3 * s), new THREE.Vector3(Math.cos(a) * 0.44 * s, h, Math.sin(a) * 0.44 * s));
    kit.addPart(g, createTubeFactory(curve, 1, 0.035 * s, 4), metal, { name: 'lantern_frame' });
  }
  kit.addPart(g, createCylinderFactory({ radiusTop: 0.3 * s, radiusBottom: 0.18 * s, height: 0.2 * s, lowRadial: 8, relief: createRingRelief(0.05 * s, 0.01 * s) }),
    metal, { name: 'lantern_base', position: [0, -0.1 * s, 0] });
  kit.addPart(g, createLatheFactory([
    new THREE.Vector2(0.52 * s, 0), new THREE.Vector2(0.5 * s, 0.06 * s), new THREE.Vector2(0.3 * s, 0.3 * s),
    new THREE.Vector2(0.1 * s, 0.48 * s), new THREE.Vector2(0.06 * s, 0.56 * s), new THREE.Vector2(0, 0.58 * s),
  ], 8, createRivetRelief(0.08 * s, 0.018 * s, 0.006 * s)), metal, { name: 'lantern_cap', position: [0, h, 0] });
  kit.addPart(g, createSphereFactory(0.08 * s, 6, 4), metal, { name: 'finial', position: [0, h + 0.62 * s, 0] });
  if (snow) {
    kit.addPart(g, createSphereFactory(0.4 * s, 8, 4, createNoiseRelief(0.02 * s, 6 / s), Math.PI / 2), createSnowMaterial(),
      { name: 'cap_snow', position: [0, h + 0.1 * s, 0], scale: [1, 0.55, 1] });
  }
  return g;
}

export function buildStreetlamp(kit: PartKit, root: THREE.Object3D, rng: Rng, p: LampParams, withLights: boolean) {
  const s = p.height / 8; // proportions authored for an 8 cm lamp (≈ 3.8 m at 1:48)
  const metal = createSurfaceMaterial(p.poleColor, 0.4, 0.7);
  const lightColor = new THREE.Color(p.lightColor);
  const glass = createGlowMaterial(lightColor, p.intensity, { color: lightColor, transparent: true, opacity: 0.92, roughness: 0.15 });
  const poleTop = p.style === 'hook' ? p.height * 0.92 : p.height * 0.86;

  kit.addPart(root, createLatheFactory([
    new THREE.Vector2(0.55 * s, 0), new THREE.Vector2(0.55 * s, 0.12 * s), new THREE.Vector2(0.42 * s, 0.2 * s),
    new THREE.Vector2(0.4 * s, 0.6 * s), new THREE.Vector2(0.28 * s, 0.75 * s), new THREE.Vector2(0.18 * s, 1.1 * s),
    new THREE.Vector2(0.14 * s, 1.3 * s),
  ], 8, combineReliefs(createFluteRelief(8, 0.025 * s), createNoiseRelief(0.006, 12))), metal, { name: 'lamp_base' });
  kit.addPart(root, createCylinderFactory({ radiusTop: 0.09 * s, radiusBottom: 0.12 * s, height: poleTop - 1.3 * s, lowRadial: 8,
    relief: createFluteRelief(10, 0.018 * s) }), metal, { name: 'pole', position: [0, 1.3 * s + (poleTop - 1.3 * s) / 2, 0] });
  for (const y of [1.3 * s, poleTop * 0.55, poleTop]) {
    kit.addPart(root, createTorusFactory(0.13 * s, 0.04 * s, 4, 10, createRingRelief(0.01 * s, 0.006 * s)), metal,
      { name: 'collar', position: [0, y, 0], rotation: [Math.PI / 2, 0, 0] });
  }

  const lanterns: THREE.Vector3[] = [];
  if (p.style === 'hook') {
    const arm = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, poleTop - 0.4 * s, 0), new THREE.Vector3(0.15 * s, poleTop + 0.25 * s, 0),
      new THREE.Vector3(0.8 * s, poleTop + 0.35 * s, 0), new THREE.Vector3(1.35 * s, poleTop + 0.05 * s, 0),
    ]);
    kit.addPart(root, createTubeFactory(arm, 12, 0.06 * s, 5), metal, { name: 'arm' });
    const lantern = addLantern(kit, root, metal, glass, false, s * 0.8);
    lantern.position.set(1.35 * s, poleTop - 1.15 * s, 0);
    lanterns.push(lantern.position.clone().add(new THREE.Vector3(0, 0.4 * s, 0)));
  } else if (p.style === 'double') {
    kit.addPart(root, createBoxFactory(2.4 * s, 0.1 * s, 0.1 * s), metal, { name: 'crossbar', position: [0, poleTop, 0] });
    for (const side of [-1, 1]) {
      const scroll = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.15 * s, poleTop - 0.5 * s, 0), new THREE.Vector3(side * 0.7 * s, poleTop - 0.25 * s, 0),
        new THREE.Vector3(side * 1.1 * s, poleTop - 0.02 * s, 0),
      ]);
      kit.addPart(root, createTubeFactory(scroll, 8, 0.04 * s, 4), metal, { name: 'scroll' });
      const lantern = addLantern(kit, root, metal, glass, p.snow, s * 0.75);
      lantern.position.set(side * 1.1 * s, poleTop + 0.12 * s, 0);
      lanterns.push(lantern.position.clone().add(new THREE.Vector3(0, 0.4 * s, 0)));
    }
  } else {
    // Victorian: ladder bar under a single lantern.
    kit.addPart(root, createBoxFactory(1.1 * s, 0.08 * s, 0.08 * s), metal, { name: 'ladder_bar', position: [0, poleTop - 0.35 * s, 0] });
    for (const side of [-1, 1]) kit.addPart(root, createSphereFactory(0.06 * s, 6, 4), metal, { position: [side * 0.55 * s, poleTop - 0.35 * s, 0] });
    const lantern = addLantern(kit, root, metal, glass, p.snow, s);
    lantern.position.set(0, poleTop + 0.12 * s, 0);
    lanterns.push(lantern.position.clone().add(new THREE.Vector3(0, 0.45 * s, 0)));
  }

  if (p.wreath) {
    kit.addPart(root, createTorusFactory(0.32 * s, 0.11 * s, 5, 10, createNoiseRelief(0.04 * s, 20 / s, 3)),
      createSurfaceMaterial('#1f4a2a', 0.85), { name: 'wreath', position: [0, poleTop * 0.62, 0.14 * s] });
    kit.addPart(root, createBoxFactory(0.22 * s, 0.14 * s, 0.07 * s), createSurfaceMaterial('#b3122e', 0.45),
      { name: 'bow', position: [0, poleTop * 0.62 - 0.3 * s, 0.22 * s] });
  }
  if (p.garland) {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 40; i++) {
      const t = i / 40, a = t * Math.PI * 2 * 4;
      pts.push(new THREE.Vector3(Math.cos(a) * 0.17 * s, 1.4 * s + t * (poleTop * 0.5 - 1.4 * s), Math.sin(a) * 0.17 * s));
    }
    kit.addPart(root, createTubeFactory(new THREE.CatmullRomCurve3(pts), 60, 0.07 * s, 4, false,
      createNoiseRelief(0.03 * s, 25 / s, rng.int(0, 99))), createSurfaceMaterial('#1f4a2a', 0.9), { name: 'garland' });
  }

  for (const pos of lanterns) {
    const pool = createGlowPool(lightColor, 3.2 * s, 0.35);
    pool.position.set(pos.x, 0.04, pos.z);
    root.add(pool);
    if (withLights) {
      const light = new THREE.PointLight(lightColor, 40 * p.intensity / 3 * s * s, 25 * s, 2);
      light.position.copy(pos);
      light.castShadow = true;
      light.shadow.mapSize.set(512, 512);
      light.shadow.bias = -0.002;
      light.shadow.camera.near = 0.1;
      root.add(light);
    }
  }
  return {
    animate: (time: number) => { glass.emissiveIntensity = p.intensity * (0.96 + 0.04 * Math.sin(time * 11 + p.seed)); },
  };
}

export const streetlampAsset = defineAsset<LampParams>({
  id: 'streetlamp',
  label: 'Streetlamp',
  scaleNote: '1:48 lamp: 8 cm ≈ 3.8 m real',
  defaults: { seed: 9, style: 'victorian', height: 8, poleColor: '#1d2420', lightColor: WARM_LIGHT, intensity: 3, wreath: true, garland: false, snow: true },
  params: [
    { key: 'style', label: 'Style', kind: 'select', options: ['victorian', 'hook', 'double'] },
    { key: 'height', label: 'Height (cm)', kind: 'number', min: 5, max: 12, step: 0.5 },
    { key: 'poleColor', label: 'Pole', kind: 'color' },
    { key: 'lightColor', label: 'Light', kind: 'color' },
    { key: 'intensity', label: 'Glow', kind: 'number', min: 0, max: 6, step: 0.1 },
    { key: 'wreath', label: 'Wreath', kind: 'boolean' },
    { key: 'garland', label: 'Garland', kind: 'boolean' },
    { key: 'snow', label: 'Snow cap', kind: 'boolean' },
  ],
  build({ params, rng, kit, inGallery }) {
    return buildStreetlamp(kit, kit.root, rng, params, !inGallery);
  },
});
