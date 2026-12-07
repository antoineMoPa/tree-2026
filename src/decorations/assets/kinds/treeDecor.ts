// Decorations that hang in the tree. Every builder puts its hang point at the origin and hangs along -y.
import * as THREE from 'three';
import {
  createBoxFactory, createDeformedFactory, createLatheFactory, createSphereFactory, createStaticFactory, createTubeFactory,
} from '../geometry';
import { createGlossyMaterial, createGlowMaterial, createIceMaterial, createMetalMaterial, createSnowMaterial, createSurfaceMaterial } from '../materials';
import { combineReliefs, createFacetRelief, createGlitterRelief, createNoiseRelief, createRingRelief, createWoodGrainRelief } from '../relief';
import type { PartKit } from '../parts';
import type { Rng } from '../rng';
import { defineAsset } from '../types';
import { addCandyCane } from './bulbs';
import { STANDARD_HOOK_DROP, addStandardHook } from './hooks';
import { addOrnament } from './ornaments';

type DecorParams = { seed: number; kind: string; glow: number; frost: boolean };

export const KINDS = ['all', 'ball', 'glass icicle', 'pinecone', 'snowflake', 'candy cane', 'bead garland', 'star topper'] as const;

/** A gold wire hook from the branch (origin) down to the ornament's loop. */
function addHook(kit: PartKit, parent: THREE.Object3D, drop: number) {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.4, 0.5, 0), new THREE.Vector3(0, 0.9, 0), new THREE.Vector3(0.3, 0.4, 0),
    new THREE.Vector3(0.1, -drop * 0.5, 0), new THREE.Vector3(0, -drop, 0),
  ]);
  kit.addPart(parent, createTubeFactory(curve, 16, 0.05, 4), createMetalMaterial('#d4a94f', 0.3), { name: 'hook', castShadow: false });
}

export function addGlassIcicle(kit: PartKit, parent: THREE.Object3D, rng: Rng) {
  const L = rng.range(10, 15), r = 0.7;
  const profile: THREE.Vector2[] = [];
  for (let k = 0; k <= 8; k++) {
    const f = k / 8;
    profile.push(new THREE.Vector2(k === 0 ? 0 : r * Math.pow(f, 0.7), -L * (1 - f)));
  }
  const twist = rng.range(1.5, 3) * Math.PI;
  const factory = createDeformedFactory(createLatheFactory(profile, 6, createFacetRelief(6, 0.12), 48, 10), (p) => {
    const a = (-p.y / L) * twist, c = Math.cos(a), s = Math.sin(a);
    const x = p.x * c - p.z * s, z = p.x * s + p.z * c;
    p.x = x; p.z = z;
  });
  const g = new THREE.Group();
  parent.add(g);
  addStandardHook(kit, g);
  const hung = new THREE.Group();
  hung.position.y = -(STANDARD_HOOK_DROP - 1.2);
  g.add(hung);
  kit.addPart(hung, createSphereFactory(0.35, 6, 4), createMetalMaterial('#d8d8d8', 0.25), { name: 'icicle_cap', position: [0, -1.4, 0] });
  kit.addPart(hung, factory, createIceMaterial('#e8f6ff'), { name: 'glass_icicle', position: [0, -1.6, 0] });
}

export function addPinecone(kit: PartKit, parent: THREE.Object3D, rng: Rng, frost: boolean) {
  const g = new THREE.Group();
  parent.add(g);
  addStandardHook(kit, g);
  const hung = new THREE.Group();
  hung.position.y = -(STANDARD_HOOK_DROP - 1.4);
  g.add(hung);
  const scaleMat = createSurfaceMaterial('#6b4426', 0.85);
  const H = rng.range(5.5, 7);
  const cone = new THREE.Group();
  cone.position.y = -1.6;
  hung.add(cone);
  kit.addPart(cone, createLatheFactory([new THREE.Vector2(0, -H), new THREE.Vector2(0.8, -H * 0.75), new THREE.Vector2(1.1, -H * 0.4),
    new THREE.Vector2(0.7, -0.2), new THREE.Vector2(0.25, 0)], 7, createWoodGrainRelief('y', 0.04, 2)), scaleMat, { name: 'pinecone_core' });
  const scaleFactory = createDeformedFactory(createSphereFactory(0.55, 6, 4, combineReliefs(createWoodGrainRelief('x', 0.03, 7), createNoiseRelief(0.02, 8))),
    (p) => { p.y *= 0.25; p.z *= 0.8; if (p.x < 0) p.x *= 0.4; });
  const snow = createSnowMaterial();
  const n = 46, golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const y = -H * (0.08 + 0.86 * t);
    const radius = Math.sin(Math.PI * Math.min(1, 0.15 + t)) * 1.1 + 0.2;
    const a = i * golden;
    const holder = new THREE.Group();
    holder.position.set(Math.cos(a) * radius * 0.7, y, Math.sin(a) * radius * 0.7);
    holder.rotation.set(0, -a, -0.5 - t * 0.4);
    cone.add(holder);
    kit.addPart(holder, scaleFactory, frost && t < 0.6 && i % 2 === 0 ? snow : scaleMat, { name: 'pinecone_scale', scale: 0.7 + radius * 0.35 });
  }
}

export function addSnowflake(kit: PartKit, parent: THREE.Object3D, rng: Rng, glow: number) {
  const g = new THREE.Group();
  parent.add(g);
  addStandardHook(kit, g);
  const hung = new THREE.Group();
  hung.position.y = -(STANDARD_HOOK_DROP - 1);
  g.add(hung);
  const mat = createGlossyMaterial('#f4f8ff', 0.25, { iridescence: 1, iridescenceIOR: 1.4, emissive: '#bcd8ff', emissiveIntensity: glow * 0.1 });
  const R = rng.range(3.5, 4.5);
  const flake = new THREE.Group();
  flake.position.y = -1 - R;
  hung.add(flake);
  const sparkle = createGlitterRelief(0.02, 12, rng.int(0, 99));
  const branchAt = [rng.range(0.35, 0.45), rng.range(0.6, 0.7)];
  for (let i = 0; i < 6; i++) {
    const arm = new THREE.Group();
    arm.rotation.z = (i / 6) * Math.PI * 2;
    flake.add(arm);
    kit.addPart(arm, createBoxFactory(0.28, R, 0.15, sparkle), mat, { name: 'flake_arm', position: [0, R / 2, 0] });
    for (const f of branchAt) for (const side of [-1, 1]) {
      const len = R * (1 - f) * 0.6;
      kit.addPart(arm, createBoxFactory(0.2, len, 0.12, sparkle), mat,
        { name: 'flake_branch', position: [side * Math.sin(0.9) * len / 2, R * f + Math.cos(0.9) * len / 2, 0], rotation: [0, 0, -side * 0.9] });
    }
  }
  kit.addPart(flake, createSphereFactory(0.45, 6, 4, sparkle), mat, { name: 'flake_center', scale: [1, 1, 0.4] });
}

function addBeadGarland(kit: PartKit, parent: THREE.Object3D, rng: Rng, span: number) {
  const curve = new THREE.CatmullRomCurve3([0, 0.25, 0.5, 0.75, 1].map((t) =>
    new THREE.Vector3((t - 0.5) * span, -span * 0.28 * (1 - Math.pow(2 * t - 1, 2)), 0)));
  const count = Math.floor(curve.getLength() / 1.25);
  const beads = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.55, 1), createGlossyMaterial('#ffffff', 0.15, { metalness: 0.4 }), count);
  const palette = [new THREE.Color('#c8102e'), new THREE.Color('#d4a94f'), new THREE.Color('#c8102e'), new THREE.Color('#f2ede2')];
  const m = new THREE.Matrix4();
  for (let i = 0; i < count; i++) {
    m.makeTranslation(curve.getPointAt(i / (count - 1)));
    beads.setMatrixAt(i, m);
    beads.setColorAt(i, palette[i % palette.length]!);
  }
  beads.name = 'bead_garland';
  beads.castShadow = true;
  parent.add(beads);
  void rng;
}

/** Tree topper: a faceted 3D star (two pyramids per spike) on a sleeve that slides over the leader. */
function createStarGeometry(outer: number, inner: number, depth: number): THREE.BufferGeometry {
  const pts: number[] = [];
  const front = [0, 0, depth], back = [0, 0, -depth];
  for (let i = 0; i < 10; i++) {
    const a0 = (i / 10) * Math.PI * 2 + Math.PI / 2, a1 = ((i + 1) / 10) * Math.PI * 2 + Math.PI / 2;
    const r0 = i % 2 === 0 ? outer : inner, r1 = i % 2 === 0 ? inner : outer;
    const p0 = [Math.cos(a0) * r0, Math.sin(a0) * r0, 0], p1 = [Math.cos(a1) * r1, Math.sin(a1) * r1, 0];
    pts.push(...p0, ...p1, ...front, ...p1, ...p0, ...back);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  g.computeVertexNormals();
  return g;
}

export function addStarTopper(kit: PartKit, parent: THREE.Object3D, glow: number, withLights: boolean) {
  const g = new THREE.Group();
  parent.add(g);
  const gold = createGlowMaterial('#ffd27a', glow, { color: '#e0b04a', metalness: 0.8, roughness: 0.25 });
  kit.addPart(g, createLatheFactory([new THREE.Vector2(1.2, 0), new THREE.Vector2(1.0, 4), new THREE.Vector2(0.7, 6.5), new THREE.Vector2(0.3, 7)], 8,
    createRingRelief(0.6, 0.06, 2)), createMetalMaterial('#d4a94f', 0.3), { name: 'topper_sleeve' });
  kit.addPart(g, createStaticFactory(() => createStarGeometry(9, 3.8, 1.8)), gold, { name: 'topper_star', position: [0, 15.5, 0] });
  if (withLights) {
    const light = new THREE.PointLight('#ffd27a', 120, 60, 2);
    light.position.set(0, 15.5, 4);
    g.add(light);
  }
  return g;
}

/** A display fir branch along +x at the origin: stem plus needle tufts. */
function addFirBranch(kit: PartKit, parent: THREE.Object3D, rng: Rng, length: number) {
  const stem = new THREE.CatmullRomCurve3([new THREE.Vector3(-length / 2, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(length / 2, -2, 0)]);
  kit.addPart(parent, createTubeFactory(stem, 12, 0.45, 5, false, createWoodGrainRelief('x', 0.06, 3)), createSurfaceMaterial('#4a3424', 0.9), { name: 'branch_stem' });
  const needles = createSurfaceMaterial('#1d3a24', 0.85);
  const tuft = createLatheFactory([new THREE.Vector2(0, -4.5), new THREE.Vector2(0.45, -2), new THREE.Vector2(0.3, 0)], 5,
    combineReliefs(createFacetRelief(14, 0.08), createNoiseRelief(0.05, 6)), 32);
  const tufts = Math.floor(length / 1.0);
  for (let i = 0; i < tufts; i++) {
    const t = i / tufts;
    const p = stem.getPointAt(t);
    for (const side of [-1, 1]) {
      kit.addPart(parent, tuft, needles, {
        name: 'needle_tuft', position: [p.x, p.y, p.z],
        rotation: [side * rng.range(1.0, 1.4), rng.range(-0.4, 0.4), rng.range(0.8, 1.3)],
      });
    }
  }
  return stem;
}

/** One hung decoration of the given kind; the hang point (on the branch) is the holder's origin. */
export function addHungDecoration(kit: PartKit, holder: THREE.Object3D, rng: Rng, kind: string, params: { seed: number; glow: number; frost: boolean }): void {
  if (kind === 'ball') {
    addHook(kit, holder, 1.2);
    const ball = addOrnament(kit, holder, rng, { seed: params.seed, count: 1, diameter: 7, finish: 'mixed', pattern: 'mixed', palette: 'traditional' });
    ball.position.y = -1.6 - (ball.userData.radius as number) * 1.25;
  } else if (kind === 'glass icicle') addGlassIcicle(kit, holder, rng);
  else if (kind === 'pinecone') addPinecone(kit, holder, rng, params.frost);
  else if (kind === 'snowflake') addSnowflake(kit, holder, rng, params.glow);
  else if (kind === 'candy cane') {
    // The crook (top of the cane) hooks over the branch; the shaft hangs below it.
    const cane = new THREE.Group();
    cane.position.set(-11 * 0.12, -11 - 11 * 0.12 + 0.3, 0);
    holder.add(cane);
    addCandyCane(kit, cane, 11, 0, new THREE.Vector3(0, 0, 0));
  } else if (kind === 'bead garland') {
    holder.position.z += 0.8;
    addBeadGarland(kit, holder, rng, 10);
  }
}

export const treeDecorAsset = defineAsset<DecorParams>({
  id: 'tree-decor',
  label: 'In-tree decorations',
  scaleNote: 'Real size: icicles 10–15 cm, pinecones 6 cm, flakes 8 cm, topper 25 cm',
  defaults: { seed: 31, kind: 'all', glow: 2.5, frost: true },
  params: [
    { key: 'kind', label: 'Decoration', kind: 'select', options: KINDS },
    { key: 'glow', label: 'Topper / flake glow', kind: 'number', min: 0, max: 6, step: 0.1 },
    { key: 'frost', label: 'Frosted pinecones', kind: 'boolean' },
  ],
  build({ params, rng, kit, inGallery }) {
    const root = kit.root;
    const branchY = 30;
    const kinds = params.kind === 'all' ? KINDS.filter((k) => k !== 'all' && k !== 'star topper') : [params.kind];
    if (params.kind === 'star topper') {
      addStarTopper(kit, root, params.glow, !inGallery);
      return {};
    }
    const length = Math.max(24, kinds.length * 11);
    const branch = new THREE.Group();
    branch.position.y = branchY;
    root.add(branch);
    const stem = addFirBranch(kit, branch, rng, length);
    const swingers: { obj: THREE.Object3D; phase: number }[] = [];
    kinds.forEach((kind, i) => {
      const t = (i + 0.5) / kinds.length;
      const anchor = stem.getPointAt(t);
      const holder = new THREE.Group();
      holder.position.copy(anchor).add(new THREE.Vector3(0, -0.4, 1.2));
      branch.add(holder);
      addHungDecoration(kit, holder, rng, kind, params);
      if (kind !== 'bead garland') swingers.push({ obj: holder, phase: rng.range(0, 6) });
    });
    return {
      animate: (time: number) => {
        for (const s of swingers) s.obj.rotation.z = Math.sin(time * 1.3 + s.phase) * 0.04;
      },
    };
  },
});
