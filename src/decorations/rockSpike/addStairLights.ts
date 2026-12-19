import * as THREE from 'three';
import { createCylinderFactory, createStaticFactory } from '../assets/geometry';
import { addBulb, type ChristmasMaterials } from '../assets/kinds/houseChristmas';
import { createSurfaceMaterial } from '../assets/materials';
import type { PartKit } from '../assets/parts';
import { countSpikeSteps, measureStairAngle, measureStairInnerRadius, measureStepAngle, type RockSpikeShape } from './shapeRockSpike';

/** A railing of lights down the outer edge of the stairs: short posts, a sagging wire, colored bulbs. Units: cm. */

const STEPS_PER_POST = 3;
const POST_HEIGHT = 1.35;
const WIRE_SAG = 0.32;
const BULBS_PER_SPAN = 3;
const POST = createCylinderFactory({ radiusTop: 0.045, radiusBottom: 0.06, height: POST_HEIGHT + 0.3, lowRadial: 5 });

function placePostTop(shape: RockSpikeShape, step: number): THREE.Vector3 {
  const y = shape.height - (step + 1) * shape.stepRise;
  const angle = measureStairAngle(shape, (step + 0.5) * measureStepAngle(shape));
  const radius = measureStairInnerRadius(shape, y) + shape.stairWidth - 0.16;
  return new THREE.Vector3(Math.sin(angle) * radius, y + POST_HEIGHT, Math.cos(angle) * radius);
}

export function addStairLights(kit: PartKit, parent: THREE.Object3D, shape: RockSpikeShape, christmas: ChristmasMaterials): void {
  const lights = new THREE.Group();
  lights.name = 'stair-lights';
  parent.add(lights);
  const iron = createSurfaceMaterial('#23201e', 0.7);
  const posts: THREE.Vector3[] = [];
  for (let step = 0; step < countSpikeSteps(shape) - 3; step += STEPS_PER_POST) posts.push(placePostTop(shape, step));
  for (const top of posts) kit.addPart(lights, POST, iron, { name: 'stair_post', position: [top.x, top.y - (POST_HEIGHT + 0.3) / 2, top.z] });

  const wire: THREE.Vector3[] = [];
  const radiusOf = (p: THREE.Vector3): number => Math.hypot(p.x, p.z);
  let bulb = 0;
  for (let i = 0; i < posts.length - 1; i++) {
    const from = posts[i]!, to = posts[i + 1]!;
    const samples = BULBS_PER_SPAN * 2;
    for (let s = 0; s < samples; s++) {
      const t = s / samples;
      const point = from.clone().lerp(to, t);
      // Around the rock, not straight through the curve.
      const radius = THREE.MathUtils.lerp(radiusOf(from), radiusOf(to), t) / radiusOf(point);
      point.set(point.x * radius, point.y - WIRE_SAG * 4 * t * (1 - t), point.z * radius);
      wire.push(point);
      if (s % 2 === 1) addBulb(kit, lights, christmas, new THREE.Vector3(point.x, point.y - 0.1, point.z), bulb++, 1.35);
    }
  }
  wire.push(posts.at(-1)!);
  const curve = new THREE.CatmullRomCurve3(wire);
  kit.addPart(lights, createStaticFactory(() => new THREE.TubeGeometry(curve, wire.length * 2, 0.022, 3)), iron, { name: 'stair_wire', castShadow: false });
}
