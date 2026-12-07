import * as THREE from 'three';
import { createBoxFactory, createSphereFactory, createStripFactory, type StripFrame } from '../geometry';
import { createGlossyMaterial, createSurfaceMaterial } from '../materials';
import { combineReliefs, createGrosgrainRelief, createNoiseRelief, createSatinEdgeRelief, type ReliefFn } from '../relief';
import type { PartKit } from '../parts';
import type { Rng } from '../rng';
import { defineAsset } from '../types';

type RibbonParams = {
  seed: number; gifts: number; paper: string; ribbonColor: string; ribbonWidth: number; finish: string;
  loops: number; tails: number; curlTurns: number;
};

const PAPERS = ['mixed', 'stripes', 'dots', 'plaid', 'kraft', 'plain'] as const;
const PAPER_COLORS = ['#1f5a34', '#b3122e', '#1c2a5a', '#e8e1d0', '#c9a24a', '#7a2848'];

function createWrappingPaperTexture(kind: string, rng: Rng): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d')!;
  const base = kind === 'kraft' ? '#a47b52' : rng.pick(PAPER_COLORS);
  const accent = kind === 'kraft' ? '#7c5636' : rng.pick(PAPER_COLORS.filter((x) => x !== base));
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = accent;
  if (kind === 'stripes') for (let i = 0; i < 8; i++) ctx.fillRect(i * 32, 0, 10, 256);
  if (kind === 'dots') for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    ctx.beginPath(); ctx.arc(x * 32 + (y % 2) * 16 + 8, y * 32 + 8, 5, 0, Math.PI * 2); ctx.fill();
  }
  if (kind === 'plaid') {
    ctx.globalAlpha = 0.45;
    for (let i = 0; i < 4; i++) { ctx.fillRect(i * 64 + 10, 0, 18, 256); ctx.fillRect(0, i * 64 + 10, 256, 18); }
    ctx.globalAlpha = 1;
  }
  if (kind === 'kraft') for (let i = 0; i < 400; i++) { ctx.globalAlpha = 0.15; ctx.fillRect(rng.range(0, 256), rng.range(0, 256), 2, 2); }
  ctx.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function measureStripLength(frameAt: (t: number) => StripFrame): number {
  let len = 0;
  let prev = frameAt(0).point;
  for (let i = 1; i <= 40; i++) { const p = frameAt(i / 40).point; len += p.distanceTo(prev); prev = p; }
  return len;
}

function createRibbonRelief(finish: string, lengthCm: number, width: number): ReliefFn {
  return finish === 'grosgrain'
    ? combineReliefs(createGrosgrainRelief(7, 0.012, lengthCm), createSatinEdgeRelief(width * 0.03))
    : combineReliefs(createSatinEdgeRelief(width * 0.04), createNoiseRelief(0.008, 3));
}

/** A bow on top of a gift: pinched loops, a knot, and curling tails. Origin is the knot. */
export function addRibbonBow(kit: PartKit, parent: THREE.Object3D, rng: Rng, p: RibbonParams, ribbon: THREE.Material, halfExtent: number) {
  const up = new THREE.Vector3(0, 1, 0);
  const rw = p.ribbonWidth;
  for (let i = 0; i < p.loops; i++) {
    const a = (i / p.loops) * Math.PI * 2 + rng.range(-0.25, 0.25);
    const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const e = rng.range(0.3, 0.75) + (i % 2) * 0.25;
    const d = dir.clone().multiplyScalar(Math.cos(e)).addScaledVector(up, Math.sin(e));
    const q = dir.clone().multiplyScalar(-Math.sin(e)).addScaledVector(up, Math.cos(e));
    const across = new THREE.Vector3().crossVectors(d, q).normalize();
    const L = rw * rng.range(2.0, 2.8), H = rw * rng.range(0.9, 1.3);
    const frameAt = (t: number): StripFrame => {
      const th = t * Math.PI * 2;
      const pinch = 0.35 + 0.65 * Math.pow(Math.sin(t * Math.PI), 0.5);
      const twist = Math.sin(th) * 0.25;
      return {
        point: d.clone().multiplyScalar(L * (1 - Math.cos(th)) / 2).addScaledVector(q, (H / 2) * Math.sin(th)),
        across: across.clone().applyAxisAngle(d, twist).multiplyScalar(pinch),
      };
    };
    kit.addPart(parent, createStripFactory(frameAt, rw, 18, createRibbonRelief(p.finish, measureStripLength(frameAt), rw)), ribbon, { name: 'bow_loop' });
  }
  kit.addPart(parent, createSphereFactory(rw * 0.42, 8, 6, createNoiseRelief(0.02, 6)), ribbon, { name: 'bow_knot', scale: [1, 0.7, 1] });

  for (let i = 0; i < p.tails; i++) {
    const a = rng.range(0, Math.PI * 2);
    const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const side = new THREE.Vector3().crossVectors(dir, up);
    const R = rw * rng.range(0.25, 0.4);
    const reach = halfExtent * rng.range(1.2, 1.7);
    const turns = p.curlTurns * rng.range(0.8, 1.2);
    const axisAt = (s: number) => {
      const over = Math.max(0, s * reach - halfExtent);
      return dir.clone().multiplyScalar(s * reach).addScaledVector(up, R + 0.05 - over * over * 0.25);
    };
    const frameAt = (t: number): StripFrame => {
      const phi = t * turns * Math.PI * 2;
      const r = R * (0.4 + 0.6 * Math.min(1, t * 4)) * (1 - t * 0.35);
      const axis = axisAt(t);
      const tangent = axisAt(Math.min(1, t + 0.01)).sub(axisAt(Math.max(0, t - 0.01))).normalize();
      return {
        point: axis.addScaledVector(up, -Math.cos(phi) * r).addScaledVector(side, Math.sin(phi) * r),
        across: tangent.multiplyScalar(0.92),
      };
    };
    kit.addPart(parent, createStripFactory(frameAt, rw * 0.6, Math.ceil(24 + turns * 14),
      createRibbonRelief(p.finish, measureStripLength(frameAt), rw * 0.6)), ribbon, { name: 'curl_tail' });
  }
}

function addGift(kit: PartKit, parent: THREE.Object3D, rng: Rng, p: RibbonParams, size: THREE.Vector3, ribbon: THREE.Material) {
  const paperKind = p.paper === 'mixed' ? rng.pick(PAPERS.slice(1)) : p.paper;
  const paper = createSurfaceMaterial('#ffffff', paperKind === 'kraft' ? 0.85 : 0.45, 0, { map: createWrappingPaperTexture(paperKind, rng) });
  const gift = new THREE.Group();
  parent.add(gift);
  const crinkle = combineReliefs(createNoiseRelief(0.03, 1.4, rng.int(0, 999)), createNoiseRelief(0.008, 9));
  kit.addPart(gift, createBoxFactory(size.x, size.y, size.z, crinkle, 8), paper, { name: 'gift_box', position: [0, size.y / 2, 0] });
  // Lid seam.
  // Every stacked surface sits at its own height (box < lid < band A < band B) so no faces are coplanar.
  const lidH = size.y * 0.18, lidTop = size.y + 0.04;
  kit.addPart(gift, createBoxFactory(size.x + 0.12, lidH, size.z + 0.12, crinkle), paper, { name: 'gift_lid', position: [0, lidTop - lidH / 2, 0] });
  const rw = p.ribbonWidth;
  const band = createRibbonRelief(p.finish, 10, rw);
  const bandATop = lidTop + 0.04, bandBTop = lidTop + 0.08;
  kit.addPart(gift, createBoxFactory(size.x + 0.22, bandATop, rw, band), ribbon, { name: 'ribbon_band', position: [0, bandATop / 2, 0] });
  kit.addPart(gift, createBoxFactory(rw * 0.98, bandBTop, size.z + 0.3, band), ribbon, { name: 'ribbon_band', position: [0, bandBTop / 2, 0] });
  const bow = new THREE.Group();
  bow.position.y = bandBTop;
  gift.add(bow);
  addRibbonBow(kit, bow, rng, p, ribbon, Math.min(size.x, size.z) / 2);
  return gift;
}

export const ribbonsAsset = defineAsset<RibbonParams>({
  id: 'ribbons',
  label: 'Ribbons & gifts',
  scaleNote: 'Real size: 1–2.5 cm ribbon on 10–25 cm gifts',
  defaults: { seed: 21, gifts: 3, paper: 'mixed', ribbonColor: '#c8102e', ribbonWidth: 1.6, finish: 'satin', loops: 6, tails: 3, curlTurns: 4 },
  params: [
    { key: 'gifts', label: 'Gifts', kind: 'number', min: 1, max: 4, step: 1 },
    { key: 'paper', label: 'Paper', kind: 'select', options: PAPERS },
    { key: 'ribbonColor', label: 'Ribbon color', kind: 'color' },
    { key: 'ribbonWidth', label: 'Ribbon width (cm)', kind: 'number', min: 0.6, max: 3, step: 0.1 },
    { key: 'finish', label: 'Ribbon finish', kind: 'select', options: ['satin', 'grosgrain'] },
    { key: 'loops', label: 'Bow loops', kind: 'number', min: 2, max: 10, step: 1 },
    { key: 'tails', label: 'Curly tails', kind: 'number', min: 0, max: 6, step: 1 },
    { key: 'curlTurns', label: 'Curl turns', kind: 'number', min: 1, max: 8, step: 0.5 },
  ],
  build({ params, rng, kit }) {
    const ribbon = createGlossyMaterial(params.ribbonColor, params.finish === 'satin' ? 0.3 : 0.55,
      { side: THREE.DoubleSide, clearcoat: params.finish === 'satin' ? 0.6 : 0, sheen: 1, sheenColor: new THREE.Color('#ffffff'), sheenRoughness: 0.4 });
    let x = 0;
    for (let i = 0; i < params.gifts; i++) {
      const size = new THREE.Vector3(rng.range(10, 22), rng.range(7, 16), rng.range(10, 20));
      if (i > 0) size.multiplyScalar(0.8);
      const gift = addGift(kit, kit.root, rng, params, size, ribbon);
      gift.position.set(x + size.x / 2, 0, rng.range(-3, 3));
      gift.rotation.y = rng.range(-0.3, 0.3);
      x += size.x + 2;
    }
    kit.root.children.forEach((c) => { c.position.x -= x / 2 - 1; });
    return {};
  },
});
