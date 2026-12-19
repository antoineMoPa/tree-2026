import * as THREE from 'three';
import { sampleFractalNoise } from '../assets/rng';
import type { PartKit } from '../assets/parts';
import type { HouseSurfaceLibrary } from '../assets/houseSurfaces/bakeHouseSurfaces';
import { readSurfaceDomain } from '../assets/houseSurfaces/bakeHouseSurfaces';
import { createStaticFactory } from '../assets/geometry';
import { measureSpikeSurface, type RockSpikeShape } from './shapeRockSpike';
import { createFoamSnowMaterial } from '../buildFoamSnowPatch';
import { buildSnowDriftGeometry } from './buildSnowDrift';
import { addSpikeStaircase } from './addSpikeStaircase';
import { addStairLights } from './addStairLights';
import type { ChristmasMaterials } from '../assets/kinds/houseChristmas';

/**
 * A spike of rock that carries a house on its flat top: craggy sides, a carved staircase around it,
 * and snow lying wherever the rock is flat enough to hold it. Units: cm, y = 0 at the ground.
 */

const ANGLE_STEPS = 160;
const HEIGHT_STEPS = 110;
const TOP_RINGS = 16;
const ROW = ANGLE_STEPS + 1;
/** Depth of undisturbed snow on a flat ledge (cm). */
const SNOW_DEPTH = 0.36;

export interface SpikeHouseFootprint {
  halfWidth: number;
  halfDepth: number;
  doorX: number;
}

interface SpikeGrid {
  rows: number;
  positions: Float32Array;
  underStairs: Float32Array;
}

/** Rows run from the root up the sides, then in over the flat top to its center. */
function sampleSpikeGrid(shape: RockSpikeShape): SpikeGrid {
  const rows = HEIGHT_STEPS + 1 + TOP_RINGS;
  const positions = new Float32Array(rows * ROW * 3);
  const underStairs = new Float32Array(rows * ROW);
  for (let column = 0; column < ROW; column++) {
    // The last column repeats the first, so the rock texture can wrap.
    const angle = ((column % ANGLE_STEPS) / ANGLE_STEPS) * Math.PI * 2;
    const sin = Math.sin(angle), cos = Math.cos(angle);
    const rimRadius = measureSpikeSurface(shape, angle, shape.height).radius;
    for (let row = 0; row < rows; row++) {
      const onSide = row <= HEIGHT_STEPS;
      const y = onSide ? -shape.rootDepth + (row / HEIGHT_STEPS) * (shape.height + shape.rootDepth) : shape.height;
      const surface = onSide ? measureSpikeSurface(shape, angle, y) : null;
      const radius = surface?.radius ?? rimRadius * (1 - (row - HEIGHT_STEPS) / TOP_RINGS);
      const index = row * ROW + column;
      positions.set([sin * radius, y, cos * radius], index * 3);
      underStairs[index] = surface?.underStairs ?? 0;
    }
  }
  return { rows, positions, underStairs };
}

function buildGridGeometry(rows: number, positions: Float32Array, isVisible: (vertex: number) => boolean = () => true): THREE.BufferGeometry {
  const indices: number[] = [];
  for (let row = 0; row < rows - 1; row++) {
    for (let column = 0; column < ANGLE_STEPS; column++) {
      const a = row * ROW + column, b = a + 1, c = a + ROW, d = c + 1;
      if ([a, b, c, d].some(isVisible)) indices.push(a, b, c, b, d, c);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  // Columns 0 and ANGLE_STEPS are the same line: share their normals, or a seam shows.
  const normal = geometry.getAttribute('normal');
  const sum = new THREE.Vector3(), other = new THREE.Vector3();
  for (let row = 0; row < rows; row++) {
    const a = row * ROW, b = a + ANGLE_STEPS;
    sum.fromBufferAttribute(normal, a).add(other.fromBufferAttribute(normal, b)).normalize();
    normal.setXYZ(a, sum.x, sum.y, sum.z);
    normal.setXYZ(b, sum.x, sum.y, sum.z);
  }
  return geometry;
}

/** Cheap occlusion: a point is darker when the rock above or below it stands further out. */
function computeRecessOcclusion(grid: SpikeGrid): Float32Array {
  const colors = new Float32Array(grid.rows * ROW * 3).fill(1);
  const readRadius = (row: number, column: number): number => {
    const i = (row * ROW + column) * 3;
    return Math.hypot(grid.positions[i]!, grid.positions[i + 2]!);
  };
  for (let row = 0; row <= HEIGHT_STEPS; row++) {
    for (let column = 0; column < ROW; column++) {
      const radius = readRadius(row, column);
      let cover = 0;
      for (const offset of [-7, -4, -2, 2, 4, 7, 10]) {
        const near = row + offset;
        if (near < 0 || near > HEIGHT_STEPS) continue;
        const slope = Math.max(0, readRadius(near, column) - radius) / (Math.abs(offset) * 0.2);
        cover += (slope / (1 + slope)) * (offset > 0 ? 1.3 : 0.7);
      }
      const light = 1 - 0.65 * Math.min(1, cover / 4);
      colors.fill(light, (row * ROW + column) * 3, (row * ROW + column) * 3 + 3);
    }
  }
  return colors;
}

function buildRockGeometry(shape: RockSpikeShape, grid: SpikeGrid, domain: readonly [number, number]): THREE.BufferGeometry {
  const geometry = buildGridGeometry(grid.rows, grid.positions.slice());
  const tilesAround = Math.max(1, Math.round((Math.PI * 2 * shape.waistRadius * 1.2) / domain[0]));
  const uv = new Float32Array(grid.rows * ROW * 2);
  for (let i = 0; i < grid.rows * ROW; i++) {
    uv[i * 2] = ((i % ROW) / ANGLE_STEPS) * tilesAround;
    uv[i * 2 + 1] = grid.positions[i * 3 + 1]! / domain[1];
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setAttribute('color', new THREE.BufferAttribute(computeRecessOcclusion(grid), 3));
  return geometry;
}

function measureDistanceToSegment(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az;
  const t = THREE.MathUtils.clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}

/** Snow depth on the flat top: drifts against the house's walls, a trodden path from the door to the stairs. */
function measureTopSnowDepth(shape: RockSpikeShape, house: SpikeHouseFootprint, x: number, z: number): number {
  const gap = Math.hypot(Math.max(0, Math.abs(x) - house.halfWidth), Math.max(0, Math.abs(z) - house.halfDepth));
  const drift = 0.3 * Math.exp(-gap / 0.5);
  const landingRadius = shape.topRadius + 0.8;
  const path = measureDistanceToSegment(x, z, house.doorX, house.halfDepth,
    Math.sin(shape.landingAngle) * landingRadius, Math.cos(shape.landingAngle) * landingRadius);
  const trodden = 1 - THREE.MathUtils.smoothstep(path, 0.35, 0.95);
  return (SNOW_DEPTH + drift) * (1 - 0.6 * trodden);
}

/** The rock's own surface, lifted where it is flat enough to hold snow and tucked under it elsewhere. */
function buildSnowGeometry(shape: RockSpikeShape, grid: SpikeGrid, house: SpikeHouseFootprint, domain: readonly [number, number]): THREE.BufferGeometry {
  const rock = buildGridGeometry(grid.rows, grid.positions);
  const normal = rock.getAttribute('normal');
  const count = grid.rows * ROW;
  const positions = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);
  const holdsSnow = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const x = grid.positions[i * 3]!, y = grid.positions[i * 3 + 1]!, z = grid.positions[i * 3 + 2]!;
    const onTop = Math.floor(i / ROW) > HEIGHT_STEPS;
    const patchy = 0.12 * sampleFractalNoise(x * 0.8, y * 0.8, z * 0.8, 2, shape.seed + 31);
    const hold = onTop ? 1 : THREE.MathUtils.smoothstep(normal.getY(i) + patchy, 0.42, 0.75) * (1 - grid.underStairs[i]!);
    holdsSnow[i] = hold > 0 ? 1 : 0;
    const depth = onTop ? measureTopSnowDepth(shape, house, x, z) : SNOW_DEPTH;
    const lumps = 1 + 0.25 * sampleFractalNoise(x * 0.9, y * 0.9, z * 0.9, 2, shape.seed + 41);
    const lift = depth * lumps * hold;
    // Snow rolls a little past the edge; bare rock keeps the shell 0.12 cm under its surface.
    const push = hold > 0 ? 0.1 * hold - 0.12 * (1 - hold) : -0.12;
    positions.set([x + normal.getX(i) * push, y + lift + normal.getY(i) * (hold > 0 ? 0 : push), z + normal.getZ(i) * push], i * 3);
    uv.set([x / domain[0], (z + y) / domain[1]], i * 2);
  }
  rock.dispose();
  const geometry = buildGridGeometry(grid.rows, positions, (vertex) => holdsSnow[vertex] === 1);
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geometry;
}

/** Builds the spike under `parent`. The house's ground floor goes at `shape.height`. */
export function buildRockSpike(kit: PartKit, parent: THREE.Object3D, shape: RockSpikeShape, house: SpikeHouseFootprint, surfaces: HouseSurfaceLibrary, christmas: ChristmasMaterials): THREE.Group {
  const spike = new THREE.Group();
  spike.name = 'rock-spike';
  parent.add(spike);
  const rock = surfaces.createSurfaceMaterial('cliff', '#7d766e', { colorB: '#3f3b39' });
  const snow = surfaces.createSurfaceMaterial('snow', '#f4f7ff');
  const grid = sampleSpikeGrid(shape);
  kit.addPart(spike, createStaticFactory(() => buildRockGeometry(shape, grid, readSurfaceDomain(rock)!)), rock, { name: 'spike_rock' });
  kit.addPart(spike, createStaticFactory(() => buildSnowGeometry(shape, grid, house, readSurfaceDomain(snow)!)), snow, { name: 'spike_snow' });
  const driftSnow = createFoamSnowMaterial(true);
  driftSnow.transparent = true; // its rim fades into the ground
  kit.addPart(spike, createStaticFactory(() => buildSnowDriftGeometry(shape)), driftSnow, { name: 'spike_drift', castShadow: false });
  addSpikeStaircase(kit, spike, shape, rock, snow);
  addStairLights(kit, spike, shape, christmas);
  return spike;
}

/** The spike's round foot as a polygon in `space`'s frame, for its baked shadow on the ground. */
export function traceSpikeFoot(spike: THREE.Object3D, shape: RockSpikeShape, space: THREE.Object3D): THREE.Vector3[] {
  space.updateMatrixWorld(true);
  const toSpace = new THREE.Matrix4().copy(space.matrixWorld).invert().multiply(spike.matrixWorld);
  return Array.from({ length: 28 }, (_, i) => {
    const angle = (i / 28) * Math.PI * 2;
    return new THREE.Vector3(Math.sin(angle) * shape.footRadius, 0, Math.cos(angle) * shape.footRadius).applyMatrix4(toSpace);
  });
}
