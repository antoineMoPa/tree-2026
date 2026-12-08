/** Small value-noise helpers used to paint procedural canvas textures. */

function hashLattice(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smoothStepCurve(t: number): number {
  return t * t * (3 - 2 * t);
}

export function sampleValueNoise(x: number, y: number, seed = 0): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const tx = smoothStepCurve(x - xi);
  const ty = smoothStepCurve(y - yi);
  const a = hashLattice(xi, yi, seed);
  const b = hashLattice(xi + 1, yi, seed);
  const c = hashLattice(xi, yi + 1, seed);
  const d = hashLattice(xi + 1, yi + 1, seed);
  return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
}

/** Fractal noise in [0, 1]. */
export function sampleFractalNoise(x: number, y: number, octaves: number, seed = 0): number {
  let sum = 0;
  let amplitude = 0.5;
  let frequency = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amplitude * sampleValueNoise(x * frequency, y * frequency, seed + i * 17);
    norm += amplitude;
    amplitude *= 0.5;
    frequency *= 2.03;
  }
  return sum / norm;
}

/** Positive modulo, for wrapping lattice coordinates. */
function wrapLattice(value: number, period: number): number {
  return ((value % period) + period) % period;
}

/** Value noise that repeats every `period` units (an integer) on both axes. */
export function sampleTileableValueNoise(x: number, y: number, period: number, seed = 0): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const tx = smoothStepCurve(x - xi);
  const ty = smoothStepCurve(y - yi);
  const x0 = wrapLattice(xi, period);
  const x1 = wrapLattice(xi + 1, period);
  const y0 = wrapLattice(yi, period);
  const y1 = wrapLattice(yi + 1, period);
  const a = hashLattice(x0, y0, seed);
  const b = hashLattice(x1, y0, seed);
  const c = hashLattice(x0, y1, seed);
  const d = hashLattice(x1, y1, seed);
  return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
}

/** Fractal noise in [0, 1] that tiles every `period` units: octaves double exactly, so each one still wraps. */
export function sampleTileableFractalNoise(x: number, y: number, octaves: number, period: number, seed = 0): number {
  let sum = 0;
  let amplitude = 0.5;
  let frequency = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amplitude * sampleTileableValueNoise(x * frequency, y * frequency, period * frequency, seed + i * 17);
    norm += amplitude;
    amplitude *= 0.5;
    frequency *= 2;
  }
  return sum / norm;
}

export function createCanvas(width: number, height: number): {
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('2D canvas unavailable');
  return { canvas, context };
}
