import * as THREE from 'three';
import { createBoxFactory, createCylinderFactory, createDeformedFactory, createLatheFactory, createSphereFactory } from '../geometry';
import { createIceMaterial, createSnowMaterial, createSurfaceMaterial } from '../materials';
import { combineReliefs, createNoiseRelief, createRingRelief, createWoodGrainRelief } from '../relief';
import type { PartKit } from '../parts';
import type { Rng } from '../rng';
import { defineAsset } from '../types';

export interface IcicleRowOptions {
  span: number;
  count: number;
  maxLength: number;
  tint: string;
  drips: boolean;
}

/** Hangs a row of icicles from y=0 along local x. Reused by the house eaves. */
export function addIcicleRow(kit: PartKit, parent: THREE.Object3D, rng: Rng, o: IcicleRowOptions): void {
  const ice = createIceMaterial(o.tint);
  for (let i = 0; i < o.count; i++) {
    const x = (rng.next() - 0.5) * o.span * 0.96;
    // Longer in the middle of a run, where meltwater collects.
    const envelope = 0.35 + 0.65 * Math.sin(((x / o.span) + 0.5) * Math.PI);
    const length = o.maxLength * envelope * (0.3 + 0.7 * Math.pow(rng.next(), 0.7));
    const radius = Math.max(0.06, length * rng.range(0.08, 0.13));
    const profile: THREE.Vector2[] = [];
    const steps = 5;
    for (let k = 0; k <= steps; k++) {
      const f = k / steps;
      profile.push(new THREE.Vector2(radius * Math.pow(f, 0.85) * (k === 0 ? 0 : 1), -length * (1 - f)));
    }
    const bend = rng.range(-0.12, 0.12) * length;
    const twist = rng.range(0, Math.PI * 2);
    const seed = rng.int(0, 9999);
    const relief = combineReliefs(
      createRingRelief(Math.max(0.08, length * 0.07), radius * 0.12, 2),
      createNoiseRelief(radius * 0.18, 9, seed),
    );
    const factory = createDeformedFactory(createLatheFactory(profile, 6, relief, 48, 10), (p) => {
      const t = -p.y / length; // 0 at the root, 1 at the tip
      p.x += bend * t * t;
    });
    kit.addPart(parent, factory, ice, { name: 'icicle', position: [x, 0.02, rng.range(-0.15, 0.15)], rotation: [0, twist, 0] });
    if (o.drips && rng.chance(0.45) && length > o.maxLength * 0.35) {
      kit.addPart(parent, createSphereFactory(radius * 0.45, 6, 4), ice,
        { name: 'drip', position: [x + bend * Math.cos(twist), -length - radius * 0.3, 0], castShadow: false });
    }
  }
}

interface IcicleParams extends Record<string, string | number | boolean> {
  seed: number; span: number; count: number; maxLength: number; tint: string; drips: boolean; snowLip: boolean;
}

export const iciclesAsset = defineAsset<IcicleParams>({
  id: 'icicles',
  label: 'Icicles',
  scaleNote: '1:48 eave icicles: 0.4–3 cm ≈ 20–150 cm real',
  defaults: { seed: 7, span: 14, count: 18, maxLength: 2.2, tint: '#d8ecff', drips: true, snowLip: true },
  params: [
    { key: 'span', label: 'Beam span (cm)', kind: 'number', min: 6, max: 30, step: 1 },
    { key: 'count', label: 'Icicles', kind: 'number', min: 3, max: 40, step: 1 },
    { key: 'maxLength', label: 'Max length (cm)', kind: 'number', min: 0.4, max: 4, step: 0.1 },
    { key: 'tint', label: 'Ice tint', kind: 'color' },
    { key: 'drips', label: 'Drips', kind: 'boolean' },
    { key: 'snowLip', label: 'Snow lip', kind: 'boolean' },
  ],
  build({ params, rng, kit }) {
    const root = kit.root;
    const wood = createSurfaceMaterial('#5b3a24', 0.85);
    const postHeight = 6.5;
    const beam = new THREE.Group();
    beam.position.y = postHeight;
    root.add(beam);
    kit.addPart(beam, createBoxFactory(params.span + 1.2, 0.7, 0.7, createWoodGrainRelief('x', 0.03, 3)), wood, { name: 'beam', position: [0, 0.35, 0] });
    for (const side of [-1, 1]) {
      kit.addPart(root, createBoxFactory(0.6, postHeight, 0.6, createWoodGrainRelief('y', 0.03, 5 + side)), wood,
        { name: 'post', position: [side * params.span / 2, postHeight / 2, 0] });
    }
    if (params.snowLip) {
      const snow = createSnowMaterial();
      const lip = createDeformedFactory(
        createCylinderFactory({ radiusTop: 0.45, radiusBottom: 0.45, height: params.span + 1.4, lowRadial: 8,
          relief: createNoiseRelief(0.08, 2.2, params.seed) }),
        (p) => { if (p.x < 0) p.x *= 0.15; p.x *= 0.7; }, // flatten the bottom half onto the beam
      );
      kit.addPart(beam, lip, snow, { name: 'snow_lip', position: [0, 0.72, 0], rotation: [0, 0, Math.PI / 2] });
    }
    addIcicleRow(kit, beam, rng, { span: params.span, count: params.count, maxLength: params.maxLength, tint: params.tint, drips: params.drips });
    return {};
  },
});
