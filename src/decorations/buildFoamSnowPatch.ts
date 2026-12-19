import { FLOOR_WALL_GAP } from '../room/buildRoom';
import * as THREE from 'three';
import { createCanvas, sampleFractalNoise, sampleValueNoise } from '../noise';

/**
 * The fake-snow foam blanket people lay under a Christmas village: an irregular, lumpy
 * pad about 1.5 cm thick, tucked into the room corner and around the tree stand.
 */

/** Highest point of the pad (meters). The village sits on this plane. */
export const SNOW_PATCH_TOP = 0.022;

const PATCH_CENTER = new THREE.Vector2(0.16, 0.16);
const PATCH_RADIUS = 1.18;
const RINGS = 64;
const SEGMENTS = 200;

function computeOutlineRadius(angle: number): number {
  // Irregular, cut-by-hand outline: low-frequency wobble plus a few bites.
  const wobble = sampleFractalNoise(Math.cos(angle) * 1.6 + 5, Math.sin(angle) * 1.6 + 5, 3, 41) - 0.5;
  return PATCH_RADIUS * (1 + wobble * 0.32);
}

/** True when (x, z) (room meters) lies over the pad, `inset` meters in from its outline and clear of the walls. */
export function isOverSnowPatch(x: number, z: number, wallX: number, wallZ: number, inset = 0): boolean {
  if (x < wallX + inset || z < wallZ + inset) return false;
  const dx = x - PATCH_CENTER.x, dz = z - PATCH_CENTER.y;
  return Math.hypot(dx, dz) < computeOutlineRadius(Math.atan2(dz, dx)) - inset;
}

function computeSnowHeight(x: number, z: number, edgeRatio: number): number {
  // Rounded rolled edge, then soft mounds and fine fluff on top.
  const edge = THREE.MathUtils.smoothstep(1, 0.82, edgeRatio);
  const mounds = (sampleFractalNoise(x * 6 + 11, z * 6 + 3, 3, 7) - 0.5) * 0.016;
  const fluff = (sampleFractalNoise(x * 45, z * 45, 2, 13) - 0.5) * 0.003;
  return Math.max(0.0005, Math.min(SNOW_PATCH_TOP, (0.013 + mounds + fluff) * edge));
}

/** Tileable-enough fiber noise for the bump map: the batting's fine, fuzzy surface. */
let foamFiberTexture: THREE.CanvasTexture | null = null;
function paintFoamFiberTexture(): THREE.CanvasTexture {
  if (foamFiberTexture) return foamFiberTexture;
  const size = 256;
  const { canvas, context } = createCanvas(size, size);
  const image = context.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const clumps = sampleFractalNoise(x / 18, y / 18, 3, 5);
      const fibers = sampleValueNoise(x / 1.5, y / 4, 9) * 0.5 + sampleValueNoise(x / 4, y / 1.5, 10) * 0.5;
      const value = 255 * (0.55 * clumps + 0.45 * fibers);
      const index = (y * size + x) * 4;
      image.data[index] = image.data[index + 1] = image.data[index + 2] = value;
      image.data[index + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.NoColorSpace;
  foamFiberTexture = texture;
  return texture;
}

/** Polyester-foam snow: sheen gives the soft, fibrous rim light. Needs a uv for the fiber bump. */
export function createFoamSnowMaterial(withVertexColors: boolean): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color: '#e2e5ea',
    vertexColors: withVertexColors,
    roughness: 0.92,
    bumpMap: paintFoamFiberTexture(),
    bumpScale: 4,
    sheen: 0.45,
    sheenColor: new THREE.Color('#ffffff'),
    sheenRoughness: 0.6,
  });
}

export function buildFoamSnowPatch(wallX: number, wallZ: number): THREE.Mesh {
  const positions: number[] = [];
  const indices: number[] = [];
  positions.push(PATCH_CENTER.x, computeSnowHeight(PATCH_CENTER.x, PATCH_CENTER.y, 0), PATCH_CENTER.y);
  for (let ring = 1; ring <= RINGS; ring++) {
    const ratio = ring / RINGS;
    for (let segment = 0; segment < SEGMENTS; segment++) {
      const angle = (segment / SEGMENTS) * Math.PI * 2;
      const radius = computeOutlineRadius(angle) * ratio;
      // Pressed flat against the walls instead of passing through them.
      const x = Math.max(wallX + FLOOR_WALL_GAP, PATCH_CENTER.x + Math.cos(angle) * radius);
      const z = Math.max(wallZ + FLOOR_WALL_GAP, PATCH_CENTER.y + Math.sin(angle) * radius);
      positions.push(x, computeSnowHeight(x, z, ratio), z);
    }
  }
  for (let segment = 0; segment < SEGMENTS; segment++) {
    indices.push(0, 1 + ((segment + 1) % SEGMENTS), 1 + segment);
  }
  for (let ring = 1; ring < RINGS; ring++) {
    const inner = 1 + (ring - 1) * SEGMENTS;
    const outer = 1 + ring * SEGMENTS;
    for (let segment = 0; segment < SEGMENTS; segment++) {
      const next = (segment + 1) % SEGMENTS;
      indices.push(inner + segment, inner + next, outer + segment);
      indices.push(inner + next, outer + next, outer + segment);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  const uvs: number[] = [];
  for (let i = 0; i < positions.length; i += 3) uvs.push(positions[i]! * 6, positions[i + 2]! * 6);
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();

  // Cheap baked occlusion: dips between mounds go cooler and darker, so the lumps read under flat light.
  const colors: number[] = [];
  const dip = new THREE.Color('#aab4c4');
  const crest = new THREE.Color('#ffffff');
  const color = new THREE.Color();
  for (let i = 0; i < positions.length; i += 3) {
    const heightRatio = Math.min(1, positions[i + 1]! / SNOW_PATCH_TOP);
    color.copy(dip).lerp(crest, THREE.MathUtils.smoothstep(heightRatio, 0.25, 0.9));
    colors.push(color.r, color.g, color.b);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));

  const patch = new THREE.Mesh(geometry, createFoamSnowMaterial(true));
  patch.name = 'foam-snow-patch';
  patch.receiveShadow = true;
  patch.castShadow = false;
  return patch;
}
