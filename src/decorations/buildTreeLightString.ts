import * as THREE from 'three';
import { computeConeRadiusAt, type TreeSkeleton } from '../tree/generateTreeSkeleton';
import { createCylinderFactory, createLatheFactory } from './assets/geometry';
import { PALETTES, createBulbProfile, pickBulbRelief } from './assets/kinds/bulbs';
import { createSeededRng } from './assets/rng';
import { CENTIMETERS_TO_METERS } from './hangDecorationsOnTree';

/**
 * A C7 light string spiraling down the tree. All bulbs are one InstancedMesh (plus one for the
 * sockets): 2 draw calls for the whole string. Per-bulb color drives both the glass tint and the
 * glow, and twinkling only rewrites the instance color buffer.
 */

const BULB_STYLE = 'C7 faceted';
const BULB_SPACING_METERS = 0.095;
const SPIRAL_TURNS = 7.5;
const BASE_GLOW = 2.2;
/** C7s at full size read too chunky next to the needles; 65% sits between a C7 and a mini. */
const BULB_SIZE = 0.65;

export interface TreeLightString {
  group: THREE.Group;
  bulbCount: number;
  /** Lights that tint the needles around the string; few on purpose, each one costs per pixel. */
  fillLights: THREE.PointLight[];
  animate(time: number): void;
}

/** Point on the spiral at u in [0, 1] (bottom to top), just outside the foliage cone. */
function sampleSpiralPoint(skeleton: TreeSkeleton, u: number, out: THREE.Vector3): THREE.Vector3 {
  const { shape } = skeleton;
  const y = 0.48 + u * (shape.height - 0.62);
  const radius = computeConeRadiusAt(shape, y + 0.1) * 0.84;
  const angle = u * SPIRAL_TURNS * Math.PI * 2 + Math.PI / 4;
  return out.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
}

/** Lets per-instance color drive the emissive glow too (three only applies it to the albedo). */
function createInstanceTintedGlowMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#ffffff', emissiveIntensity: BASE_GLOW, roughness: 0.25 });
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      // three defines USE_COLOR (not USE_INSTANCING_COLOR) in the fragment stage when instance colors exist.
      '#include <emissivemap_fragment>\n#ifdef USE_COLOR\n  totalEmissiveRadiance *= vColor.rgb;\n#endif',
    );
  };
  return material;
}

export function buildTreeLightString(skeleton: TreeSkeleton): TreeLightString {
  const rng = createSeededRng(77);
  const group = new THREE.Group();
  group.name = 'tree-light-string';

  // Measure the spiral, then drop bulbs at even arc-length steps.
  const samples: THREE.Vector3[] = [];
  for (let i = 0; i <= 2000; i++) samples.push(sampleSpiralPoint(skeleton, i / 2000, new THREE.Vector3()));
  const wire = new THREE.CatmullRomCurve3(samples);
  const bulbCount = Math.floor(wire.getLength() / BULB_SPACING_METERS);

  const wireMesh = new THREE.Mesh(
    new THREE.TubeGeometry(wire, 1600, 0.0016, 4, false),
    new THREE.MeshStandardMaterial({ color: '#1d3b22', roughness: 0.55 }),
  );
  wireMesh.name = 'light_wire';
  group.add(wireMesh);

  const profile = createBulbProfile(BULB_STYLE);
  const bulbGeometry = createLatheFactory(profile, 8, pickBulbRelief(BULB_STYLE), 64).build('low');
  const socketRadius = profile[profile.length - 1]!.x * 1.1;
  const socketHeight = 1.3;
  const socketGeometry = createCylinderFactory({ radiusTop: socketRadius, radiusBottom: socketRadius * 0.95, height: socketHeight, lowRadial: 6 }).build('low');
  // Both are authored hanging along -y from the wire clip at the origin.
  socketGeometry.translate(0, -socketHeight / 2, 0);
  bulbGeometry.translate(0, -socketHeight * 0.9, 0);

  const bulbs = new THREE.InstancedMesh(bulbGeometry, createInstanceTintedGlowMaterial(), bulbCount);
  const sockets = new THREE.InstancedMesh(socketGeometry, new THREE.MeshStandardMaterial({ color: '#1d3b22', roughness: 0.5 }), bulbCount);
  bulbs.name = 'bulbs';
  sockets.name = 'bulb_sockets';

  const palette = (PALETTES.vintage ?? []).map((hex) => new THREE.Color(hex));
  const baseColors: THREE.Color[] = [];
  const twinkle: Array<{ phase: number; speed: number }> = [];
  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3().setScalar(CENTIMETERS_TO_METERS * BULB_SIZE);
  const hangDown = new THREE.Vector3(0, -1, 0);
  const pointing = new THREE.Vector3();
  const outward = new THREE.Vector3();
  for (let i = 0; i < bulbCount; i++) {
    const position = wire.getPointAt((i + 0.5) / bulbCount);
    outward.set(position.x, 0, position.z).normalize();
    // C7s on a tree point up and out at random angles, never straight down.
    pointing.copy(outward).multiplyScalar(rng.range(0.4, 0.9)).add(new THREE.Vector3(rng.range(-0.3, 0.3), rng.range(0.5, 1), rng.range(-0.3, 0.3))).normalize();
    quaternion.setFromUnitVectors(hangDown, pointing);
    matrix.compose(position, quaternion, scale);
    bulbs.setMatrixAt(i, matrix);
    sockets.setMatrixAt(i, matrix);
    const color = palette[i % palette.length]!.clone();
    baseColors.push(color);
    bulbs.setColorAt(i, color);
    twinkle.push({ phase: rng.range(0, Math.PI * 2), speed: rng.range(0.5, 1.4) });
  }
  bulbs.castShadow = false;
  sockets.castShadow = false;
  group.add(bulbs, sockets);

  // A handful of colored point lights inside the string, so the needles pick up the glow.
  const fillLights: THREE.PointLight[] = [];
  const lightHeights = [0.65, 1.05, 1.45, 1.8];
  lightHeights.forEach((y, i) => {
    const color = palette[(i * 2) % palette.length]!.clone().lerp(new THREE.Color('#ffb35c'), 0.6);
    const light = new THREE.PointLight(color, 0.16, 1.8, 2);
    const angle = Math.PI / 4 + (i % 2 === 0 ? -0.5 : 0.5);
    const radius = computeConeRadiusAt(skeleton.shape, y) * 0.75;
    light.position.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
    group.add(light);
    fillLights.push(light);
  });
  // At night the tree is the room's main light: one warm glow spills onto the floor, gifts and village.
  const spill = new THREE.PointLight('#ffb35c', 0.32, 3, 2);
  spill.position.set(0.45, 0.7, 0.45);
  group.add(spill);
  fillLights.push(spill);

  const current = new THREE.Color();
  return {
    group,
    bulbCount,
    fillLights,
    animate(time: number) {
      for (let i = 0; i < bulbCount; i++) {
        const t = twinkle[i]!;
        const level = 0.6 + 0.4 * Math.max(0, Math.sin(time * t.speed * 2 + t.phase));
        bulbs.setColorAt(i, current.copy(baseColors[i]!).multiplyScalar(level));
      }
      if (bulbs.instanceColor) bulbs.instanceColor.needsUpdate = true;
    },
  };
}
