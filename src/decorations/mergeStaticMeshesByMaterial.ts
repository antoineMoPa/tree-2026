import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Static batching: the asset kits build one Mesh per part (a pinecone alone is ~50 meshes).
 * This bakes every static mesh under `root` into one mesh per distinct material, so a tree full
 * of decorations costs a few dozen draw calls instead of thousands.
 */

function describeMaterialForBatching(material: THREE.Material): string {
  const m = material as THREE.MeshPhysicalMaterial;
  // Glowing materials are often animated (flicker, twinkle): keep their identity so the animation still reaches them.
  if (m.emissiveIntensity > 0 && m.emissive && m.emissive.getHex() !== 0) return material.uuid;
  return JSON.stringify([
    m.type, m.color?.getHex(), m.roughness, m.metalness, m.emissive?.getHex(), m.emissiveIntensity,
    m.map?.uuid, m.clearcoat, m.iridescence, m.opacity, m.transparent, m.side, m.vertexColors,
  ]);
}

function prepareGeometryForMerge(mesh: THREE.Mesh, toRoot: THREE.Matrix4, withColors: boolean): THREE.BufferGeometry {
  const source = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
  const geometry = new THREE.BufferGeometry();
  const position = source.getAttribute('position');
  geometry.setAttribute('position', position);
  if (!source.getAttribute('normal')) source.computeVertexNormals();
  geometry.setAttribute('normal', source.getAttribute('normal'));
  geometry.setAttribute('uv', source.getAttribute('uv') ?? new THREE.BufferAttribute(new Float32Array(position.count * 2), 2));
  // Baked per-vertex occlusion rides along; parts without it read as unoccluded.
  if (withColors) geometry.setAttribute('color', source.getAttribute('color') ?? new THREE.BufferAttribute(new Float32Array(position.count * 3).fill(1), 3));
  geometry.applyMatrix4(toRoot);
  return geometry;
}

/** `keepSeparate` leaves a mesh untouched, e.g. wheels that spin on their own. */
export function mergeStaticMeshesByMaterial(
  root: THREE.Object3D,
  keepSeparate: (mesh: THREE.Mesh) => boolean = () => false,
): { before: number; after: number } {
  root.updateMatrixWorld(true);
  const rootInverse = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const batches = new Map<string, { material: THREE.Material; geometries: THREE.BufferGeometry[]; castShadow: boolean }>();
  const merged: THREE.Mesh[] = [];
  let before = 0;

  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || (mesh as THREE.InstancedMesh).isInstancedMesh || Array.isArray(mesh.material) || keepSeparate(mesh)) return;
    before++;
    merged.push(mesh);
    const key = describeMaterialForBatching(mesh.material);
    const batch = batches.get(key) ?? { material: mesh.material, geometries: [], castShadow: false };
    batch.geometries.push(prepareGeometryForMerge(mesh, new THREE.Matrix4().multiplyMatrices(rootInverse, mesh.matrixWorld), mesh.material.vertexColors));
    batch.castShadow ||= mesh.castShadow;
    batches.set(key, batch);
  });

  for (const mesh of merged) mesh.removeFromParent();
  for (const batch of batches.values()) {
    const geometry = mergeGeometries(batch.geometries);
    if (!geometry) continue;
    const mesh = new THREE.Mesh(geometry, batch.material);
    mesh.castShadow = batch.castShadow;
    mesh.receiveShadow = true;
    mesh.renderOrder = batch.material.transparent ? 1 : 0;
    mesh.name = 'decoration_batch';
    root.add(mesh);
  }
  return { before, after: batches.size };
}
