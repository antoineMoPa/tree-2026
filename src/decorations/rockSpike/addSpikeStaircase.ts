import * as THREE from 'three';
import { createStaticFactory } from '../assets/geometry';
import { applyPlanarSurfaceUvs } from '../assets/houseSurfaces/finishHouseSurfaces';
import type { PartKit } from '../assets/parts';
import { createSeededRng, sampleFractalNoise } from '../assets/rng';
import { countSpikeSteps, measureStairAngle, measureStairInnerRadius, measureStepAngle, type RockSpikeShape } from './shapeRockSpike';

/** How far each step's slab runs into the rock (cm), so no gap shows behind it. */
const STEP_EMBED = 1.1;
const STEP_SNOW_DEPTH = 0.2;

interface StepBox {
  from: number;
  to: number;
  inner: number;
  outer: number;
  bottom: number;
  top: number;
}

/** A box bent around the spike's axis: x runs along the stairs, y up, z outward. */
function buildCurvedSlab(box: StepBox, segments: readonly [number, number, number], shapeTop?: (along: number, out: number) => number): THREE.BufferGeometry {
  const geometry = new THREE.BoxGeometry(1, 1, 1, ...segments);
  const position = geometry.getAttribute('position');
  const start = Math.min(box.from, box.to), span = Math.abs(box.to - box.from);
  for (let i = 0; i < position.count; i++) {
    const along = position.getX(i) + 0.5, out = position.getZ(i) + 0.5;
    const angle = start + along * span;
    const radius = THREE.MathUtils.lerp(box.inner, box.outer, out);
    const isTop = position.getY(i) > 0;
    const y = isTop ? box.top + (shapeTop?.(along, out) ?? 0) : box.bottom;
    position.setXYZ(i, Math.sin(angle) * radius, y, Math.cos(angle) * radius);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** Stone steps winding down from the landing, each with its own snow: deep by the rock, trodden in the middle. */
export function addSpikeStaircase(kit: PartKit, parent: THREE.Object3D, shape: RockSpikeShape, stone: THREE.Material, snow: THREE.Material): void {
  const stairs = new THREE.Group();
  stairs.name = 'spike-stairs';
  parent.add(stairs);
  const rng = createSeededRng(shape.seed);
  const stepAngle = measureStepAngle(shape);
  const steps = countSpikeSteps(shape);
  for (let i = 0; i < steps; i++) {
    const top = shape.height - (i + 1) * shape.stepRise + rng.range(-0.04, 0.04);
    const inner = measureStairInnerRadius(shape, top);
    const outer = inner + shape.stairWidth + rng.range(-0.12, 0.14);
    // Each slab runs a little under the next one up.
    const slab: StepBox = {
      from: measureStairAngle(shape, (i - 0.12) * stepAngle), to: measureStairAngle(shape, (i + 1) * stepAngle + rng.range(0, 0.012)),
      inner: inner - STEP_EMBED, outer, bottom: top - shape.stepRise - 0.35, top,
    };
    kit.addPart(stairs, createStaticFactory(() => buildCurvedSlab(slab, [3, 1, 3])), stone, { name: 'spike_step' });

    const cap: StepBox = { ...slab, from: measureStairAngle(shape, i * stepAngle), to: measureStairAngle(shape, (i + 0.95) * stepAngle), inner: inner - 0.6, outer: outer - 0.07, bottom: top - 0.04 };
    const shapeSnow = (along: number, out: number): number => {
      const edge = Math.min(1, 5 * Math.min(along, 1 - along), 5 * (1 - out));
      const trodden = Math.exp(-(((out - 0.62) / 0.17) ** 2));
      const againstRock = 0.5 * (1 - THREE.MathUtils.smoothstep(out, 0.15, 0.5));
      const lumps = 0.25 * sampleFractalNoise(along * 2 + i * 3.1, out * 3, 0, 2, shape.seed);
      return STEP_SNOW_DEPTH * Math.sqrt(Math.max(0, edge)) * (1 + againstRock + lumps - 0.65 * trodden);
    };
    kit.addPart(stairs, createStaticFactory(() => buildCurvedSlab(cap, [8, 1, 10], shapeSnow)), snow, { name: 'spike_step_snow' });
  }
  applyPlanarSurfaceUvs(stairs);
}
