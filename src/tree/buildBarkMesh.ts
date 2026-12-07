import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  Mesh,
  MeshStandardMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  Vector3,
} from 'three';
import { createCanvas, sampleFractalNoise } from '../noise';
import { computeConeOcclusion, type Limb, type TreeSkeleton } from './generateTreeSkeleton';

const RADIAL_SEGMENTS_BY_ORDER = [12, 6, 4, 3] as const;
const BARK_TINT_BY_ORDER = ['#5e5044', '#4f3a2b', '#5f4230', '#6e4c33'] as const;

/** Fir bark: grey-brown, mostly smooth with faint vertical fissures and resin blisters. */
function paintBarkTexture(): CanvasTexture {
  const size = 256;
  const { canvas, context } = createCanvas(size, size);
  const image = context.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const fissure = sampleFractalNoise(u * 24, v * 3, 4, 3);
      const mottling = sampleFractalNoise(u * 8, v * 8, 3, 9);
      const blister = Math.max(0, sampleFractalNoise(u * 14, v * 14, 2, 21) - 0.68) * 3;
      const shade = 0.62 + mottling * 0.45 - Math.max(0, 0.42 - fissure) * 1.3 + blister * 0.35;
      const index = (y * size + x) * 4;
      image.data[index] = Math.min(255, 200 * shade);
      image.data[index + 1] = Math.min(255, 190 * shade);
      image.data[index + 2] = Math.min(255, 178 * shade);
      image.data[index + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  const texture = new CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function countLimbVertices(limbs: Limb[]): number {
  let total = 0;
  for (const limb of limbs) total += limb.points.length * (RADIAL_SEGMENTS_BY_ORDER[limb.order] + 1);
  return total;
}

function countLimbIndices(limbs: Limb[]): number {
  let total = 0;
  for (const limb of limbs) total += (limb.points.length - 1) * RADIAL_SEGMENTS_BY_ORDER[limb.order] * 6;
  return total;
}

/** Merges every limb into one tube geometry: one draw call for all the wood. */
export function buildBarkGeometry(skeleton: TreeSkeleton): BufferGeometry {
  const { limbs } = skeleton;
  const vertexCount = countLimbVertices(limbs);
  const positions = new Float32Array(vertexCount * 3);
  const normals = new Float32Array(vertexCount * 3);
  const uvs = new Float32Array(vertexCount * 2);
  const colors = new Float32Array(vertexCount * 3);
  const indices = new Uint32Array(countLimbIndices(limbs));

  const tangent = new Vector3();
  const normal = new Vector3();
  const binormal = new Vector3();
  const reference = new Vector3();
  const radial = new Vector3();
  const tint = new Color();
  let vertex = 0;
  let index = 0;

  for (const limb of limbs) {
    const radialSegments = RADIAL_SEGMENTS_BY_ORDER[limb.order];
    tint.set(BARK_TINT_BY_ORDER[limb.order]);
    const firstVertex = vertex;
    let arcLength = 0;
    for (let i = 0; i < limb.points.length; i++) {
      const point = limb.points[i]!;
      const previous = limb.points[Math.max(0, i - 1)]!;
      const next = limb.points[Math.min(limb.points.length - 1, i + 1)]!;
      tangent.copy(next).sub(previous).normalize();
      if (i > 0) arcLength += point.distanceTo(previous);
      reference.set(0, 1, 0);
      if (Math.abs(tangent.y) > 0.9) reference.set(1, 0, 0);
      normal.crossVectors(reference, tangent).normalize();
      binormal.crossVectors(tangent, normal);
      const radius = limb.radii[i]!;
      const occlusion = computeConeOcclusion(skeleton, point);
      for (let r = 0; r <= radialSegments; r++) {
        const angle = (r / radialSegments) * Math.PI * 2;
        radial.copy(normal).multiplyScalar(Math.cos(angle)).addScaledVector(binormal, Math.sin(angle));
        positions[vertex * 3] = point.x + radial.x * radius;
        positions[vertex * 3 + 1] = point.y + radial.y * radius;
        positions[vertex * 3 + 2] = point.z + radial.z * radius;
        normals[vertex * 3] = radial.x;
        normals[vertex * 3 + 1] = radial.y;
        normals[vertex * 3 + 2] = radial.z;
        uvs[vertex * 2] = (r / radialSegments) * Math.max(1, Math.round(radius * 60));
        uvs[vertex * 2 + 1] = arcLength * 3;
        colors[vertex * 3] = tint.r * occlusion;
        colors[vertex * 3 + 1] = tint.g * occlusion;
        colors[vertex * 3 + 2] = tint.b * occlusion;
        vertex++;
      }
    }
    for (let i = 0; i < limb.points.length - 1; i++) {
      for (let r = 0; r < radialSegments; r++) {
        const a = firstVertex + i * (radialSegments + 1) + r;
        const b = a + radialSegments + 1;
        indices[index++] = a;
        indices[index++] = b;
        indices[index++] = a + 1;
        indices[index++] = b;
        indices[index++] = b + 1;
        indices[index++] = a + 1;
      }
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new BufferAttribute(colors, 3));
  geometry.setIndex(new BufferAttribute(indices, 1));
  geometry.computeBoundingSphere();
  return geometry;
}

export function buildBarkMesh(skeleton: TreeSkeleton): Mesh {
  const material = new MeshStandardMaterial({
    map: paintBarkTexture(),
    vertexColors: true,
    roughness: 0.92,
    metalness: 0,
  });
  const mesh = new Mesh(buildBarkGeometry(skeleton), material);
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  mesh.name = 'bark';
  return mesh;
}
