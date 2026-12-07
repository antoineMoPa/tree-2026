import * as THREE from 'three';
import { createCylinderFactory, createLatheFactory, createTubeFactory } from '../geometry';
import { createGlowMaterial, createGlowPool, createSurfaceMaterial } from '../materials';
import { combineReliefs, createFacetRelief, createGlitterRelief, createRingRelief, type ReliefFn } from '../relief';
import type { PartKit } from '../parts';
import type { Rng } from '../rng';
import { defineAsset } from '../types';

type BulbParams = {
  seed: number; style: string; palette: string; count: number; span: number; sag: number;
  twinkle: boolean; candyCanePosts: boolean;
};

const STYLES = ['C9', 'C7 faceted', 'mini', 'G40 globe'] as const;
export const PALETTES: Record<string, readonly string[]> = {
  classic: ['#ff2a2a', '#20d24a', '#2a6bff', '#ffb21a', '#ff5ad1'],
  'warm white': ['#ffcf8a', '#ffc070', '#ffd9a0'],
  pastel: ['#ff9ec4', '#9ed8ff', '#b6ffb0', '#fff09e', '#d3b0ff'],
  vintage: ['#e8341c', '#1f8f4a', '#1c56c8', '#f29b12', '#c2186b', '#e8e1c9'],
};

/** Real-world bulb dimensions (cm): length, max diameter. */
export function createBulbProfile(style: string): THREE.Vector2[] {
  const v = (x: number, y: number) => new THREE.Vector2(x, y);
  if (style === 'mini') return [v(0, -1.5), v(0.2, -1.35), v(0.3, -0.9), v(0.27, -0.4), v(0.22, 0)];
  if (style === 'G40 globe') return [v(0, -4.1), v(1.2, -3.8), v(1.95, -2.4), v(1.7, -0.9), v(0.7, -0.15), v(0.6, 0)];
  if (style === 'C7 faceted') return [v(0, -4.3), v(0.5, -4.0), v(1.0, -3.0), v(1.1, -1.8), v(0.75, -0.6), v(0.6, 0)];
  return [v(0, -5.7), v(0.6, -5.3), v(1.3, -3.9), v(1.45, -2.5), v(1.05, -1.0), v(0.75, 0)];
}

export function pickBulbRelief(style: string): ReliefFn {
  if (style === 'C7 faceted') return createFacetRelief(12, 0.08);
  if (style === 'mini') return createRingRelief(0.12, 0.008);
  return createGlitterRelief(0.004, 30);
}

/** Wire with a helical twist (two-strand wire) baked in. */
function createTwistedWireRelief(lengthCm: number, radius: number): ReliefFn {
  return (_p, _n, uv) => radius * 0.25 * Math.abs(Math.sin((uv.y * 2 + uv.x * lengthCm * 1.2) * Math.PI));
}

function createCandyCaneTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#f6f1ea';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#c8102e';
  for (let i = -2; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(i * 48, 0); ctx.lineTo(i * 48 + 22, 0); ctx.lineTo(i * 48 + 22 + 128, 128); ctx.lineTo(i * 48 + 128, 128);
    ctx.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(10, 1);
  return t;
}

export function addCandyCane(kit: PartKit, parent: THREE.Object3D, height: number, facing: number, position: THREE.Vector3) {
  const r = height * 0.12;
  const pts = [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, height * 0.5, 0), new THREE.Vector3(0, height, 0)];
  for (let a = Math.PI * 0.85; a >= -0.1; a -= Math.PI / 6) pts.push(new THREE.Vector3(r + r * Math.cos(a), height + r * Math.sin(a), 0));
  const curve = new THREE.CatmullRomCurve3(pts);
  const mat = createSurfaceMaterial('#ffffff', 0.35, 0, { map: createCandyCaneTexture() });
  kit.addPart(parent, createTubeFactory(curve, 20, height * 0.035, 8, false, createGlitterRelief(0.006, 20)), mat,
    { name: 'candy_cane', position: [position.x, position.y, position.z], rotation: [0, facing, 0] });
}

export function buildLightString(kit: PartKit, parent: THREE.Object3D, rng: Rng, p: BulbParams, withLights: boolean) {
  const colors = PALETTES[p.palette] ?? PALETTES.classic!;
  const height = 13;
  const start = new THREE.Vector3(-p.span / 2, height, 0), end = new THREE.Vector3(p.span / 2, height, 0);
  const wirePts: THREE.Vector3[] = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    const x = THREE.MathUtils.lerp(start.x, end.x, t);
    wirePts.push(new THREE.Vector3(x, height - p.sag * (1 - Math.pow(2 * t - 1, 2)), Math.sin(t * 9 + p.seed) * 0.3));
  }
  const wire = new THREE.CatmullRomCurve3(wirePts);
  const wireRadius = 0.12;
  kit.addPart(parent, createTubeFactory(wire, 64, wireRadius, 5, false, createTwistedWireRelief(wire.getLength(), wireRadius)),
    createSurfaceMaterial('#1d3b22', 0.55), { name: 'wire' });
  if (p.candyCanePosts) {
    addCandyCane(kit, parent, height + 1, Math.PI, new THREE.Vector3(start.x, 0, 0));
    addCandyCane(kit, parent, height + 1, 0, new THREE.Vector3(end.x, 0, 0));
  }

  const profile = createBulbProfile(p.style);
  const bulbScale = 1;
  const socketR = profile[profile.length - 1]!.x * 1.1;
  const socketH = p.style === 'mini' ? 0.5 : 1.3;
  const socketMat = createSurfaceMaterial('#1d3b22', 0.5);
  const bulbFactory = createLatheFactory(profile, 8, pickBulbRelief(p.style), 64);
  const socketFactory = createCylinderFactory({ radiusTop: socketR, radiusBottom: socketR * 0.95, height: socketH, lowRadial: 6,
    relief: combineReliefs(createRingRelief(0.18, 0.04)) });
  const bulbs: { mat: THREE.MeshStandardMaterial; phase: number; speed: number; base: number }[] = [];
  const lights: THREE.PointLight[] = [];
  for (let i = 0; i < p.count; i++) {
    const t = (i + 0.5) / p.count;
    const point = wire.getPointAt(t);
    const color = new THREE.Color(colors[i % colors.length]);
    const mat = createGlowMaterial(color, 2.6, { color, roughness: p.style === 'C9' ? 0.45 : 0.2 });
    const holder = new THREE.Group();
    holder.position.copy(point);
    holder.rotation.set(rng.range(-0.35, 0.35), rng.range(0, Math.PI * 2), rng.range(-0.25, 0.25));
    parent.add(holder);
    kit.addPart(holder, socketFactory, socketMat, { name: 'socket', position: [0, -socketH / 2, 0], castShadow: false });
    kit.addPart(holder, bulbFactory, mat, { name: 'bulb', position: [0, -socketH * 0.9, 0], scale: bulbScale, castShadow: false });
    bulbs.push({ mat, phase: rng.range(0, Math.PI * 2), speed: rng.range(0.6, 1.6), base: 2.6 });
    const pool = createGlowPool(color, p.style === 'mini' ? 3 : 6, 0.12);
    pool.position.set(point.x, 0.05, point.z);
    parent.add(pool);
    if (withLights && i % Math.max(1, Math.ceil(p.count / 5)) === 0) {
      const light = new THREE.PointLight(color, 25, 30, 2);
      light.position.copy(point).add(new THREE.Vector3(0, -3, 0));
      parent.add(light);
      lights.push(light);
    }
  }
  return {
    animate: (time: number) => {
      if (!p.twinkle) return;
      for (const b of bulbs) b.mat.emissiveIntensity = b.base * (0.55 + 0.45 * Math.max(0, Math.sin(time * b.speed * 2 + b.phase)));
    },
  };
}

export const bulbsAsset = defineAsset<BulbParams>({
  id: 'bulbs',
  label: 'Light bulbs',
  scaleNote: 'Real size: C9 5.7 cm, C7 4.3 cm, mini 1.5 cm, G40 4 cm',
  defaults: { seed: 5, style: 'C9', palette: 'vintage', count: 10, span: 40, sag: 6, twinkle: true, candyCanePosts: true },
  params: [
    { key: 'style', label: 'Bulb', kind: 'select', options: STYLES },
    { key: 'palette', label: 'Palette', kind: 'select', options: Object.keys(PALETTES) },
    { key: 'count', label: 'Bulbs', kind: 'number', min: 3, max: 30, step: 1 },
    { key: 'span', label: 'Span (cm)', kind: 'number', min: 15, max: 80, step: 1 },
    { key: 'sag', label: 'Sag (cm)', kind: 'number', min: 0, max: 10, step: 0.5 },
    { key: 'twinkle', label: 'Twinkle', kind: 'boolean' },
    { key: 'candyCanePosts', label: 'Candy cane posts', kind: 'boolean' },
  ],
  build({ params, rng, kit, inGallery }) {
    return buildLightString(kit, kit.root, rng, params, !inGallery);
  },
});

