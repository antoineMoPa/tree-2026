import * as THREE from 'three';
import { createCylinderFactory, createSphereFactory, createTorusFactory } from '../geometry';
import { createGlossyMaterial, createMetalMaterial, createSurfaceMaterial } from '../materials';
import { createGlitterRelief, createNoiseRelief, createRingRelief, type ReliefFn } from '../relief';
import type { PartKit } from '../parts';
import type { Rng } from '../rng';
import { defineAsset } from '../types';

type OrnamentParams = { seed: number; count: number; diameter: number; finish: string; pattern: string; palette: string };

const FINISHES = ['mixed', 'glossy', 'matte', 'glitter', 'mercury'] as const;
const PATTERNS = ['mixed', 'plain', 'stripes', 'band', 'dots'] as const;
const PALETTES: Record<string, readonly string[]> = {
  traditional: ['#b3122e', '#1f5a34', '#c9a24a', '#e8e1d0'],
  frosty: ['#9cc7e8', '#e8f1f8', '#5d7fa6', '#c0c8d8'],
  candy: ['#e84a7a', '#f7d64a', '#5fc6b8', '#f2f0ea'],
  midnight: ['#1c2a5a', '#6b1f4a', '#c9a24a', '#2a5a5a'],
};

function createPatternTexture(pattern: string, base: string, accent: string): THREE.CanvasTexture | null {
  if (pattern === 'plain') return null;
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = accent;
  if (pattern === 'stripes') for (let i = 0; i < 8; i++) ctx.fillRect(i * 32, 0, 12, 128);
  if (pattern === 'band') {
    ctx.fillRect(0, 52, 256, 24);
    ctx.fillStyle = '#e8c766';
    ctx.fillRect(0, 48, 256, 3); ctx.fillRect(0, 77, 256, 3);
  }
  if (pattern === 'dots') {
    for (let row = 0; row < 5; row++) for (let i = 0; i < 10; i++) {
      ctx.beginPath();
      ctx.ellipse(i * 25.6 + (row % 2) * 12.8, 16 + row * 24, 4, 6, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function createFinishMaterial(finish: string, color: string, map: THREE.Texture | null): THREE.MeshStandardMaterial {
  const tinted = map ? '#ffffff' : color;
  if (finish === 'matte') return createSurfaceMaterial(tinted, 0.62, 0, { map });
  if (finish === 'glitter') return createSurfaceMaterial(tinted, 0.35, 0.6, { map });
  if (finish === 'mercury') {
    const m = createMetalMaterial(new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.35), 0.12);
    m.map = map;
    return m;
  }
  return createGlossyMaterial(tinted, 0.12, { map });
}

function pickFinishRelief(finish: string, r: number, seed: number): ReliefFn {
  if (finish === 'glitter') return createGlitterRelief(r * 0.012, 18 / r, seed);
  if (finish === 'mercury') return createNoiseRelief(r * 0.02, 1.2 / r, seed); // hand-blown dents
  if (finish === 'matte') return createNoiseRelief(r * 0.004, 10 / r, seed);
  return createNoiseRelief(r * 0.003, 3 / r, seed);
}

export function addOrnament(kit: PartKit, parent: THREE.Object3D, rng: Rng, p: OrnamentParams): THREE.Group {
  const palette = PALETTES[p.palette] ?? PALETTES.traditional!;
  const finish = p.finish === 'mixed' ? rng.pick(FINISHES.slice(1)) : p.finish;
  const pattern = p.pattern === 'mixed' ? rng.pick(PATTERNS.slice(1)) : p.pattern;
  const r = (p.diameter / 2) * rng.range(0.85, 1.1);
  const color = rng.pick(palette);
  const accent = rng.pick(palette.filter((c) => c !== color));
  const ball = new THREE.Group();
  ball.userData.radius = r;
  parent.add(ball);
  const material = createFinishMaterial(finish, color, createPatternTexture(pattern, color, accent));
  kit.addPart(ball, createSphereFactory(r, 16, 12, pickFinishRelief(finish, r, rng.int(0, 999))), material, { name: 'ornament_ball' });
  const gold = createMetalMaterial('#c9a24a', 0.35);
  const capR = r * 0.2, capH = r * 0.26;
  kit.addPart(ball, createCylinderFactory({ radiusTop: capR * 0.85, radiusBottom: capR, height: capH, lowRadial: 8,
    relief: createRingRelief(capH / 6, capR * 0.06, 2) }), gold, { name: 'cap', position: [0, r * 0.97 + capH / 2 - capR * 0.2, 0] });
  kit.addPart(ball, createTorusFactory(capR * 0.45, capR * 0.07, 4, 10), gold,
    { name: 'hanger', position: [0, r * 0.97 + capH + capR * 0.3, 0], castShadow: false });
  return ball;
}

export const ornamentsAsset = defineAsset<OrnamentParams>({
  id: 'ornaments',
  label: 'Ornament balls',
  scaleNote: 'Real size: 5–10 cm glass balls fallen under the tree',
  defaults: { seed: 12, count: 7, diameter: 7, finish: 'mixed', pattern: 'mixed', palette: 'traditional' },
  params: [
    { key: 'count', label: 'Balls', kind: 'number', min: 1, max: 16, step: 1 },
    { key: 'diameter', label: 'Diameter (cm)', kind: 'number', min: 4, max: 10, step: 0.5 },
    { key: 'finish', label: 'Finish', kind: 'select', options: FINISHES },
    { key: 'pattern', label: 'Pattern', kind: 'select', options: PATTERNS },
    { key: 'palette', label: 'Palette', kind: 'select', options: Object.keys(PALETTES) },
  ],
  build({ params, rng, kit }) {
    const placed: { x: number; z: number; r: number }[] = [];
    for (let i = 0; i < params.count; i++) {
      const ball = addOrnament(kit, kit.root, rng, params);
      const r = params.diameter / 2 * 1.1;
      let x = 0, z = 0;
      for (let attempt = 0; attempt < 60; attempt++) {
        const spread = params.diameter * (0.6 + Math.sqrt(params.count) * 0.75);
        x = rng.range(-spread, spread); z = rng.range(-spread, spread) * 0.7;
        if (placed.every((q) => Math.hypot(q.x - x, q.z - z) > q.r + r)) break;
      }
      placed.push({ x, z, r });
      // Resting on its side: the cap points sideways, slightly up.
      ball.position.set(x, (ball.userData.radius as number) * 0.98, z);
      ball.rotation.set(rng.range(1.1, 1.5), rng.range(0, Math.PI * 2), 0, 'YXZ');
    }
    return {};
  },
});
