// Relief functions: surface detail that only the high-density source mesh carries.
// The baker transfers it into the low-poly mesh as a tangent-space normal map.
import * as THREE from 'three';
import { sampleFractalNoise } from './rng';

/** Returns a displacement along the vertex normal, in cm. */
export type ReliefFn = (p: THREE.Vector3, n: THREE.Vector3, uv: THREE.Vector2) => number;

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Distance from x to the nearest multiple of period, as a fraction of the period [0, 0.5]. */
const distanceToGridLine = (x: number, period: number) => {
  const f = ((x / period) % 1 + 1) % 1;
  return Math.min(f, 1 - f);
};

export function combineReliefs(...reliefs: ReliefFn[]): ReliefFn {
  return (p, n, uv) => reliefs.reduce((sum, relief) => sum + relief(p, n, uv), 0);
}

export function createNoiseRelief(amplitude: number, frequency: number, seed = 0, octaves = 3): ReliefFn {
  return (p) => amplitude * sampleFractalNoise(p.x * frequency, p.y * frequency, p.z * frequency, octaves, seed);
}

/** Running-bond bricks with recessed mortar on vertical faces. */
export function createBrickRelief(brickW: number, brickH: number, mortarDepth: number): ReliefFn {
  return (p, n) => {
    if (Math.abs(n.y) > 0.6) return 0;
    const along = Math.abs(n.x) > Math.abs(n.z) ? p.z : p.x;
    const row = Math.floor(p.y / brickH);
    const rowGap = distanceToGridLine(p.y, brickH) * brickH;
    const colGap = distanceToGridLine(along + (row % 2) * brickW * 0.5, brickW) * brickW;
    const mortar = Math.min(rowGap, colGap);
    return -mortarDepth * (1 - smoothstep(0.02, 0.06, mortar));
  };
}

/** Horizontal clapboard siding: each board overlaps the one below. */
export function createSidingRelief(boardH: number, depth: number): ReliefFn {
  return (p, n) => {
    if (Math.abs(n.y) > 0.6) return 0;
    const f = ((p.y / boardH) % 1 + 1) % 1;
    return depth * (1 - f) - depth * 0.5;
  };
}

/** Overlapping shingles on a roof slab whose local +y is the outer face and local x runs down-slope. */
export function createShingleRelief(rowH: number, tileW: number, depth: number, seed = 0): ReliefFn {
  return (p, n) => {
    if (n.y < 0.5) return 0;
    const row = Math.floor(p.x / rowH);
    const f = ((p.x / rowH) % 1 + 1) % 1;
    const tileGap = distanceToGridLine(p.z + (row % 2) * tileW * 0.5, tileW) * tileW;
    const jitter = sampleFractalNoise(row * 3.1, Math.floor(p.z / tileW + (row % 2) * 0.5), seed, 1) * 0.25;
    return depth * (f + jitter) - depth * (1 - smoothstep(0.01, 0.05, tileGap));
  };
}

/** Wood grain stretched along one axis plus soft plank edges. */
export function createWoodGrainRelief(axis: 'x' | 'y' | 'z', depth: number, seed = 0): ReliefFn {
  return (p) => {
    const a = axis === 'x' ? p.x : axis === 'y' ? p.y : p.z;
    const b = axis === 'x' ? p.y : p.x;
    const c = axis === 'z' ? p.y : p.z;
    return depth * sampleFractalNoise(a * 0.6, b * 9, c * 9, 3, seed);
  };
}

/** Vertical flutes around the local y axis (columns, lamp posts). */
export function createFluteRelief(count: number, depth: number): ReliefFn {
  return (p, n) => {
    if (Math.abs(n.y) > 0.7) return 0;
    const angle = Math.atan2(p.z, p.x);
    return -depth * Math.pow(Math.abs(Math.sin(angle * count * 0.5)), 0.6);
  };
}

/** Horizontal rings along the local y axis (icicle ripples, bulb ridges). */
export function createRingRelief(period: number, depth: number, sharpness = 1): ReliefFn {
  return (p) => depth * Math.pow(0.5 + 0.5 * Math.sin((p.y / period) * Math.PI * 2), sharpness);
}

/** Vertical facets around the local y axis, like a pressed-glass C7 bulb. */
export function createFacetRelief(count: number, depth: number): ReliefFn {
  return (p) => {
    const angle = Math.atan2(p.z, p.x);
    const f = ((angle / (Math.PI * 2)) * count % 1 + 1) % 1;
    return -depth * Math.abs(f - 0.5) * 2;
  };
}

/** A rivet grid on flat faces. */
export function createRivetRelief(spacing: number, radius: number, height: number): ReliefFn {
  return (p, n) => {
    const u = Math.abs(n.x) > 0.6 ? p.z : p.x;
    const v = Math.abs(n.y) > 0.6 ? p.z : p.y;
    const du = distanceToGridLine(u, spacing) * spacing;
    const dv = distanceToGridLine(v, spacing) * spacing;
    const d = Math.hypot(du, dv);
    return height * (1 - smoothstep(radius * 0.5, radius, d));
  };
}

/** Ribs across a ribbon (grosgrain): uv.x runs along the ribbon. */
export function createGrosgrainRelief(ribsPerUnit: number, depth: number, lengthCm: number): ReliefFn {
  return (_p, _n, uv) => depth * Math.abs(Math.sin(uv.x * lengthCm * ribsPerUnit * Math.PI));
}

/** Raised edges along both sides of a ribbon: uv.y runs across it. */
export function createSatinEdgeRelief(depth: number): ReliefFn {
  return (_p, _n, uv) => depth * (smoothstep(0.88, 0.97, uv.y) + smoothstep(0.12, 0.03, uv.y));
}

/** Tiny random sparkle bumps (glitter, frost, snow crust). */
export function createGlitterRelief(amplitude: number, frequency: number, seed = 0): ReliefFn {
  return (p) => {
    const v = sampleFractalNoise(p.x * frequency, p.y * frequency, p.z * frequency, 1, seed);
    return amplitude * Math.max(0, v - 0.35) * 3;
  };
}
