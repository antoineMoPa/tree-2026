import * as THREE from "three";

/**
 * Replaces a geometry's UVs with a world-space box projection so bricks and
 * metal grain line up across separate pieces. Faces pick their plane from the
 * dominant axis of their normal.
 */
export function assignWorldBoxUVs(geometry: THREE.BufferGeometry, worldMatrix: THREE.Matrix4, tile: THREE.Vector2): void {
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const uv = new Float32Array(position.count * 2);
  const point = new THREE.Vector3();
  const direction = new THREE.Vector3();
  const normalMatrix = new THREE.Matrix3().getNormalMatrix(worldMatrix);
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i).applyMatrix4(worldMatrix);
    direction.fromBufferAttribute(normal, i).applyMatrix3(normalMatrix);
    const ax = Math.abs(direction.x), ay = Math.abs(direction.y), az = Math.abs(direction.z);
    let u: number, v: number;
    if (ax >= ay && ax >= az) {
      u = direction.x > 0 ? -point.z : point.z;
      v = point.y;
    } else if (ay >= az) {
      u = point.x;
      v = direction.y > 0 ? -point.z : point.z;
    } else {
      u = direction.z > 0 ? point.x : -point.x;
      v = point.y;
    }
    uv[i * 2] = u / tile.x;
    uv[i * 2 + 1] = v / tile.y;
  }
  geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
}

/** A box spanning two world corners with box-projected UVs. */
export function createWorldBox(min: THREE.Vector3, max: THREE.Vector3, material: THREE.Material, tile: THREE.Vector2): THREE.Mesh {
  const size = new THREE.Vector3().subVectors(max, min);
  const center = new THREE.Vector3().addVectors(min, max).multiplyScalar(0.5);
  const geometry = new THREE.BoxGeometry(size.x, size.y, size.z);
  assignWorldBoxUVs(geometry, new THREE.Matrix4().makeTranslation(center), tile);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.copy(center);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
