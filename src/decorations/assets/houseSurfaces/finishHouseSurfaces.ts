import * as THREE from 'three';
import { readSurfaceDomain } from './bakeHouseSurfaces';

/**
 * Two load-time passes over a built house, before its parts are batched:
 * planar UVs in cm (so baked tiles keep their real size on every part, and brick courses line up
 * from wall to gable), and per-vertex occlusion from the house's own parts (vertex colors).
 */

const UP = new THREE.Vector3(0, 1, 0);

/** Face coordinates: x along the face horizontally, y up the face (or up the slope); top faces use x/z. */
function measureFaceCoords(p: THREE.Vector3, n: THREE.Vector3, along: THREE.Vector3, up: THREE.Vector3): [number, number] {
  if (Math.abs(n.y) > 0.92) return [p.x, -p.z];
  along.set(n.z, 0, -n.x).normalize();
  up.crossVectors(n, along);
  return [p.dot(along), p.dot(up)];
}

function listSurfaceMeshes(house: THREE.Object3D): THREE.Mesh[] {
  const meshes: THREE.Mesh[] = [];
  house.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh && !Array.isArray(mesh.material) && readSurfaceDomain(mesh.material)) meshes.push(mesh);
  });
  return meshes;
}

/** Writes uv = house-space face coordinates / tile size, on every part with a baked surface material. */
export function applyPlanarSurfaceUvs(house: THREE.Object3D): void {
  house.updateMatrixWorld(true);
  const toHouse = new THREE.Matrix4();
  const normalMatrix = new THREE.Matrix3();
  const p = new THREE.Vector3(), n = new THREE.Vector3(), along = new THREE.Vector3(), up = new THREE.Vector3();
  const houseInverse = new THREE.Matrix4().copy(house.matrixWorld).invert();
  for (const mesh of listSurfaceMeshes(house)) {
    const domain = readSurfaceDomain(mesh.material as THREE.Material)!;
    toHouse.multiplyMatrices(houseInverse, mesh.matrixWorld);
    normalMatrix.getNormalMatrix(toHouse);
    const position = mesh.geometry.getAttribute('position');
    const normal = mesh.geometry.getAttribute('normal');
    const uv = new Float32Array(position.count * 2);
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i).applyMatrix4(toHouse);
      n.fromBufferAttribute(normal, i).applyMatrix3(normalMatrix).normalize();
      const [u, v] = measureFaceCoords(p, n, along, up);
      uv[i * 2] = u / domain[0];
      uv[i * 2 + 1] = v / domain[1];
    }
    mesh.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  }
}

/** Ray directions over the +z hemisphere, cosine weighted, fixed so the bake is deterministic. */
function createHemisphereDirections(count: number): THREE.Vector3[] {
  const directions: THREE.Vector3[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const r = Math.sqrt((i + 0.5) / count);
    const angle = i * golden;
    directions.push(new THREE.Vector3(r * Math.cos(angle), r * Math.sin(angle), Math.sqrt(1 - r * r)));
  }
  return directions;
}

export interface OcclusionOptions {
  /** How far occluders count (cm). */
  reach: number;
  rays: number;
  /** 0..1: how dark a fully enclosed vertex gets. */
  strength: number;
}

/** A piece of an occluding part, flattened once: its world box and world triangles (9 floats each). */
interface Occluder {
  mesh: THREE.Mesh;
  box: THREE.Box3;
  triangles: Float32Array;
}

/** Triangles per chunk: big segmented parts (ground snow, walls) split into many small boxes, so rays skip most of them. */
const TRIANGLES_PER_CHUNK = 32;

function flattenOccluder(mesh: THREE.Mesh): Occluder[] {
  const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
  const position = geometry.getAttribute('position');
  const all = new Float32Array(position.count * 3);
  const p = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
    all.set([p.x, p.y, p.z], i * 3);
  }
  const chunks: Occluder[] = [];
  for (let start = 0; start < all.length; start += TRIANGLES_PER_CHUNK * 9) {
    const triangles = all.subarray(start, Math.min(all.length, start + TRIANGLES_PER_CHUNK * 9));
    chunks.push({ mesh, box: new THREE.Box3().setFromArray(triangles), triangles });
  }
  return chunks;
}

function isBoxInFrontOfPlane(box: THREE.Box3, p: THREE.Vector3, n: THREE.Vector3): boolean {
  const farthest = (n.x > 0 ? box.max.x : box.min.x) - p.x;
  const y = (n.y > 0 ? box.max.y : box.min.y) - p.y;
  const z = (n.z > 0 ? box.max.z : box.min.z) - p.z;
  return farthest * n.x + y * n.y + z * n.z > 0;
}

/** Slab test: does the ray (origin o, inverse direction inv) enter the box within `far`? */
function doesRayReachBox(o: THREE.Vector3, inv: THREE.Vector3, box: THREE.Box3, far: number): boolean {
  let near = 0, end = far;
  for (const axis of ['x', 'y', 'z'] as const) {
    let t0 = (box.min[axis] - o[axis]) * inv[axis];
    let t1 = (box.max[axis] - o[axis]) * inv[axis];
    if (t0 > t1) [t0, t1] = [t1, t0];
    near = Math.max(near, t0);
    end = Math.min(end, t1);
    if (near > end) return false;
  }
  return true;
}

/** Nearest two-sided hit distance along the ray within `far` (Möller–Trumbore), or `far`. */
function measureNearestHit(o: THREE.Vector3, d: THREE.Vector3, triangles: Float32Array, far: number): number {
  let nearest = far;
  for (let i = 0; i < triangles.length; i += 9) {
    const ax = triangles[i]!, ay = triangles[i + 1]!, az = triangles[i + 2]!;
    const e1x = triangles[i + 3]! - ax, e1y = triangles[i + 4]! - ay, e1z = triangles[i + 5]! - az;
    const e2x = triangles[i + 6]! - ax, e2y = triangles[i + 7]! - ay, e2z = triangles[i + 8]! - az;
    const px = d.y * e2z - d.z * e2y, py = d.z * e2x - d.x * e2z, pz = d.x * e2y - d.y * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-9) continue;
    const invDet = 1 / det;
    const tx = o.x - ax, ty = o.y - ay, tz = o.z - az;
    const u = (tx * px + ty * py + tz * pz) * invDet;
    if (u < 0 || u > 1) continue;
    const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
    const v = (d.x * qx + d.y * qy + d.z * qz) * invDet;
    if (v < 0 || u + v > 1) continue;
    const t = (e2x * qx + e2y * qy + e2z * qz) * invDet;
    if (t > 1e-4 && t < nearest) nearest = t;
  }
  return nearest;
}

/** Bakes ambient occlusion from the house's parts into the vertex colors of its baked-surface parts. */
export function bakeVertexOcclusion(house: THREE.Object3D, options: OcclusionOptions = { reach: 2.2, rays: 8, strength: 0.75 }): void {
  house.updateMatrixWorld(true);
  const receivers = listSurfaceMeshes(house);
  const occluders: Occluder[] = [];
  house.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material) || mesh.material.transparent || mesh.name === 'glow_pool') return;
    occluders.push(...flattenOccluder(mesh));
  });
  const directions = createHemisphereDirections(options.rays);
  const basis = new THREE.Matrix4(), tangent = new THREE.Vector3(), bitangent = new THREE.Vector3();
  const p = new THREE.Vector3(), n = new THREE.Vector3(), direction = new THREE.Vector3(), inverse = new THREE.Vector3();
  const normalMatrix = new THREE.Matrix3();
  const sideways = new THREE.Vector3(1, 0, 0);

  for (const receiver of receivers) {
    const reach = new THREE.Box3().setFromObject(receiver).expandByScalar(options.reach);
    // Two-sided hits: the receiver's own faces would occlude its vertices, so it never counts.
    const nearby = occluders.filter((o) => o.mesh !== receiver && o.box.intersectsBox(reach));
    normalMatrix.getNormalMatrix(receiver.matrixWorld);
    const position = receiver.geometry.getAttribute('position');
    const normal = receiver.geometry.getAttribute('normal');
    const colors = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) {
      n.fromBufferAttribute(normal, i).applyMatrix3(normalMatrix).normalize();
      p.fromBufferAttribute(position, i).applyMatrix4(receiver.matrixWorld).addScaledVector(n, 0.01);
      tangent.crossVectors(Math.abs(n.y) < 0.9 ? UP : sideways, n).normalize();
      bitangent.crossVectors(n, tangent);
      basis.makeBasis(tangent, bitangent, n);
      // Only chunks within reach and not wholly behind the vertex's tangent plane.
      const candidates = nearby.filter((o) => o.box.distanceToPoint(p) < options.reach && isBoxInFrontOfPlane(o.box, p, n));
      let occlusion = 0;
      for (const local of directions) {
        direction.copy(local).applyMatrix4(basis).normalize();
        inverse.set(1 / direction.x, 1 / direction.y, 1 / direction.z);
        let nearest = options.reach;
        for (const occluder of candidates) {
          if (doesRayReachBox(p, inverse, occluder.box, nearest)) nearest = measureNearestHit(p, direction, occluder.triangles, nearest);
        }
        occlusion += 1 - nearest / options.reach;
      }
      const light = 1 - options.strength * (occlusion / directions.length);
      colors.set([light, light, light], i * 3);
    }
    receiver.geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }
}
