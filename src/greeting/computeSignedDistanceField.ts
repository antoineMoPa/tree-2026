/**
 * Signed distance (device px, positive inside) from a glyph coverage mask, via the exact
 * Felzenszwalb–Huttenlocher squared-distance transform. Ported from material_type.html.
 */

const FAR = 1e20;

function transformLineSquaredDistance(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array): void {
  let k = 0;
  v[0] = 0;
  z[0] = -FAR;
  z[1] = FAR;
  for (let q = 1; q < n; q++) {
    let s = (f[q]! + q * q - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!);
    while (s <= z[k]!) {
      k--;
      s = (f[q]! + q * q - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = FAR;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1]! < q) k++;
    d[q] = (q - v[k]!) * (q - v[k]!) + f[v[k]!]!;
  }
}

function measureDistanceToSeeds(width: number, height: number, isSeed: (i: number) => boolean): Float32Array {
  const n = Math.max(width, height);
  const f = new Float64Array(n);
  const d = new Float64Array(n);
  const z = new Float64Array(n + 1);
  const v = new Int32Array(n);
  const grid = new Float64Array(width * height);
  for (let i = 0; i < grid.length; i++) grid[i] = isSeed(i) ? 0 : FAR;
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) f[y] = grid[y * width + x]!;
    transformLineSquaredDistance(f, height, d, v, z);
    for (let y = 0; y < height; y++) grid[y * width + x] = d[y]!;
  }
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) f[x] = grid[y * width + x]!;
    transformLineSquaredDistance(f, width, d, v, z);
    for (let x = 0; x < width; x++) out[y * width + x] = Math.sqrt(d[x]!);
  }
  return out;
}

/** Box blur (3 passes ≈ gaussian): rounds the glyph corners so the bevels roll smoothly. */
function blurField(data: Float32Array, width: number, height: number, radius: number): Float32Array {
  const r = Math.max(1, Math.round(radius));
  const norm = 1 / (2 * r + 1);
  const src = Float32Array.from(data);
  const tmp = new Float32Array(src.length);
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < height; y++) {
      const row = y * width;
      let acc = 0;
      for (let x = -r; x <= r; x++) acc += src[row + Math.min(width - 1, Math.max(0, x))]!;
      for (let x = 0; x < width; x++) {
        tmp[row + x] = acc * norm;
        acc += src[row + Math.min(width - 1, x + r + 1)]! - src[row + Math.max(0, x - r)]!;
      }
    }
    for (let x = 0; x < width; x++) {
      let acc = 0;
      for (let y = -r; y <= r; y++) acc += tmp[Math.min(height - 1, Math.max(0, y)) * width + x]!;
      for (let y = 0; y < height; y++) {
        src[y * width + x] = acc * norm;
        acc += tmp[Math.min(height - 1, y + r + 1) * width + x]! - tmp[Math.max(0, y - r) * width + x]!;
      }
    }
  }
  return src;
}

export function computeSignedDistanceField(alpha: Uint8ClampedArray, width: number, height: number, cornerRadiusPx: number): Float32Array {
  const coverage = new Float32Array(width * height);
  for (let i = 0; i < coverage.length; i++) coverage[i] = alpha[i * 4 + 3]! / 255;
  const toInside = measureDistanceToSeeds(width, height, (i) => coverage[i]! >= 0.5);
  const toOutside = measureDistanceToSeeds(width, height, (i) => coverage[i]! < 0.5);
  const signed = new Float32Array(width * height);
  for (let i = 0; i < signed.length; i++) {
    const a = coverage[i]!;
    const s = a >= 0.5 ? toOutside[i]! - 0.5 : 0.5 - toInside[i]!;
    // Sub-pixel accuracy at the edge comes from the antialiased coverage itself.
    signed[i] = Math.abs(s) < 1 ? a - 0.5 : s;
  }
  return blurField(signed, width, height, cornerRadiusPx);
}
