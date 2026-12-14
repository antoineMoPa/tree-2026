import * as THREE from "three";
import { FIREBOX_DEPTH, FIREBOX_FLOOR_Y, GRATE, LINER, LOGS, OPENING, type LogSpec } from "./fireplace-layout";

export interface FuelBedMaterials {
  bark: THREE.MeshStandardMaterial[];
  endGrain: THREE.MeshStandardMaterial;
  embers: THREE.MeshStandardMaterial;
  grate: THREE.MeshStandardMaterial;
}

function hashNoise(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function smoothNoise(x: number, y: number): number {
  const ix = Math.floor(x), iy = Math.floor(y);
  let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const a = hashNoise(ix, iy), b = hashNoise(ix + 1, iy), c = hashNoise(ix, iy + 1), d = hashNoise(ix + 1, iy + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

/** A cylinder with knots and an uneven cross-section, aligned between two points. */
function createLogMesh(log: LogSpec, bark: THREE.Material, endGrain: THREE.Material): THREE.Mesh {
  const axis = new THREE.Vector3().subVectors(log.end, log.start);
  const length = axis.length();
  const geometry = new THREE.CylinderGeometry(log.radius, log.radius, length, 40, 18, false);
  const position = geometry.getAttribute("position");
  const point = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i);
    const angle = Math.atan2(point.z, point.x);
    const along = point.y / length;
    const radial = Math.hypot(point.x, point.z);
    if (radial < 1e-5) continue;
    const bump = 0.07 * (smoothNoise(Math.cos(angle) * 2 + log.seed, along * 6) - 0.5)
      + 0.05 * (smoothNoise(Math.sin(angle) * 4 + log.seed * 3, along * 15) - 0.5)
      + 0.05 * Math.sin(angle * 2 + log.seed);
    const scale = 1 + bump;
    point.x *= scale;
    point.z *= scale;
    position.setXYZ(i, point.x, point.y, point.z);
  }
  geometry.computeVertexNormals();
  // Bark repeats around the log about once per 25 cm of circumference.
  const uv = geometry.getAttribute("uv");
  const circumference = 2 * Math.PI * log.radius;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * circumference / 0.25 + log.seed, uv.getY(i) * length / 0.4);
  const mesh = new THREE.Mesh(geometry, [bark, endGrain, endGrain]);
  mesh.position.addVectors(log.start, log.end).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize());
  mesh.rotateY(log.seed);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function createBar(start: THREE.Vector3, end: THREE.Vector3, radius: number, material: THREE.Material): THREE.Mesh {
  const axis = new THREE.Vector3().subVectors(end, start);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, axis.length(), 16), material);
  mesh.position.addVectors(start, end).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Cast iron basket grate: bars front to back, two cross rails, short legs. */
function buildGrate(material: THREE.Material): THREE.Group {
  const group = new THREE.Group();
  const r = GRATE.barRadius;
  const y = GRATE.top - r;
  for (let i = 0; i < 6; i++) {
    const x = -GRATE.halfWidth + (2 * GRATE.halfWidth * i) / 5;
    group.add(createBar(new THREE.Vector3(x, y, GRATE.back), new THREE.Vector3(x, y, GRATE.front), r, material));
    group.add(createBar(new THREE.Vector3(x, y - r, GRATE.front), new THREE.Vector3(x, y + 0.07, GRATE.front + 0.012), r * 0.9, material));
  }
  for (const z of [GRATE.back + 0.03, GRATE.front + 0.03]) {
    group.add(createBar(new THREE.Vector3(-GRATE.halfWidth - 0.01, y - 2 * r, z), new THREE.Vector3(GRATE.halfWidth + 0.01, y - 2 * r, z), r, material));
    for (const x of [-GRATE.halfWidth, GRATE.halfWidth]) {
      group.add(createBar(new THREE.Vector3(x, FIREBOX_FLOOR_Y, z), new THREE.Vector3(x, y - 2 * r, z), r * 0.9, material));
    }
  }
  return group;
}

/** Coal and ash across the firebox floor, mounded slightly toward the middle. */
function buildEmberBed(material: THREE.Material): THREE.Mesh {
  const width = OPENING.right - OPENING.left - 2 * LINER - 0.01;
  const depth = FIREBOX_DEPTH - 0.02;
  const geometry = new THREE.PlaneGeometry(width, depth, 80, 40);
  geometry.rotateX(-Math.PI / 2);
  const position = geometry.getAttribute("position");
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), z = position.getZ(i);
    const mound = Math.max(0, 1 - (x / (width * 0.42)) ** 2) * Math.max(0, 1 - (z / (depth * 0.5)) ** 2);
    position.setY(i, 0.003 + 0.06 * mound + 0.008 * smoothNoise(x * 40, z * 40));
  }
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(0, FIREBOX_FLOOR_Y, -depth / 2 - 0.015);
  mesh.receiveShadow = true;
  return mesh;
}

export function buildFuelBed(materials: FuelBedMaterials): THREE.Group {
  const group = new THREE.Group();
  group.add(buildEmberBed(materials.embers));
  group.add(buildGrate(materials.grate));
  LOGS.forEach((log, index) => {
    const bark = materials.bark[index % materials.bark.length];
    if (bark) group.add(createLogMesh(log, bark, materials.endGrain));
  });
  return group;
}
