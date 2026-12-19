import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat } from 'three';
import { createSeededRandom } from '../random';

/**
 * Two combs of needles, growing from the texture's outer edges toward its middle, tiling along v (the twig).
 * Left half: the dense side rows. Right half: the sparse upper rows.
 * R is a linear brightness, G the needle's own tilt (0.5 = flat), alpha its outline.
 */

const COLUMN_WIDTH = 256;
const TEXTURE_HEIGHT = 1024;
/** Length of twig (m) one tile covers. */
export const COMB_TILE_LENGTH = 0.104;
/** Longest needle (m): what a column's width stands for. */
export const COMB_NEEDLE_LENGTH = 0.027;
const NEEDLE_WIDTH = 0.0017;
const DENSE_NEEDLES = 27;
const SPARSE_NEEDLES = 13;
/** Needles drawn per meter of twig: two dense and two sparse rows. */
export const COMB_NEEDLES_PER_METER = (2 * (DENSE_NEEDLES + SPARSE_NEEDLES)) / COMB_TILE_LENGTH;
/** Average-brightness needles are stored at this value, which leaves headroom for the light ones. */
export const COMB_BRIGHTNESS = 0.82;
export const COMB_ALPHA_TEST = 0.5;

interface MipLevel {
  data: Uint8Array;
  width: number;
  height: number;
}

function paintNeedles(): MipLevel {
  const width = COLUMN_WIDTH * 2;
  const data = new Uint8Array(width * TEXTURE_HEIGHT * 4);
  const random = createSeededRandom(41);
  // Gaps carry needle tones too, so mipmaps don't blend a dark fringe in.
  for (let i = 0; i < width * TEXTURE_HEIGHT; i++) {
    data[i * 4] = COMB_BRIGHTNESS * 225;
    data[i * 4 + 1] = 128;
  }

  const halfWidth = ((NEEDLE_WIDTH / COMB_TILE_LENGTH) * TEXTURE_HEIGHT) / 2;
  const paintRow = (needleCount: number, mirrored: boolean): void => {
    for (let n = 0; n < needleCount; n++) {
      const root = ((n + 0.5 + random.centered() * 0.6) / needleCount) * TEXTURE_HEIGHT;
      const length = random.range(0.7, 0.99) * COLUMN_WIDTH;
      const lean = random.centered() * 0.22;
      const bend = random.centered() * 0.1;
      const brightness = COMB_BRIGHTNESS * random.range(0.82, 1.16);
      const tilt = random.centered();
      for (let px = 0; px < length; px++) {
        const t = px / length;
        // Narrow at the root, widest at 72%, then a point: the old needle's outline.
        const half = halfWidth * (t < 0.72 ? 0.65 + 0.35 * (t / 0.72) : Math.sqrt((1 - t) / 0.28));
        const center = root + px * (lean + bend * t);
        for (let y = Math.floor(center - half - 1); y <= center + half + 1; y++) {
          const coverage = Math.min(1, Math.max(0, half + 0.5 - Math.abs(y + 0.5 - center)));
          if (coverage === 0) continue;
          const x = mirrored ? COLUMN_WIDTH * 2 - 1 - px : px;
          const at = (((y % TEXTURE_HEIGHT) + TEXTURE_HEIGHT) % TEXTURE_HEIGHT * width + x) * 4;
          // Darker at the root where needles overlap; one flank falls away from the light.
          const flank = 1 - 0.3 * Math.max(0, (y + 0.5 - center) / half);
          data[at] = Math.min(255, brightness * (0.72 + 0.28 * t) * flank * 255);
          data[at + 1] = 128 + 127 * tilt;
          data[at + 3] = Math.max(data[at + 3]!, coverage * 255);
        }
      }
    }
  };
  paintRow(DENSE_NEEDLES, false);
  paintRow(SPARSE_NEEDLES, true);
  return { data, width, height: TEXTURE_HEIGHT };
}

function shrinkByHalf(level: MipLevel): MipLevel {
  const width = Math.max(1, level.width >> 1), height = Math.max(1, level.height >> 1);
  const data = new Uint8Array(width * height * 4);
  const stepX = level.width > 1 ? 1 : 0, stepY = level.height > 1 ? 1 : 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const a = (y * (1 + stepY) * level.width + x * (1 + stepX)) * 4;
      const b = a + stepX * 4, c = a + stepY * level.width * 4, d = c + stepX * 4;
      for (let k = 0; k < 4; k++) {
        data[(y * width + x) * 4 + k] = (level.data[a + k]! + level.data[b + k]! + level.data[c + k]! + level.data[d + k]!) / 4 + 0.5;
      }
    }
  }
  return { data, width, height };
}

export function paintNeedleCombTexture(): DataTexture {
  const mipmaps = [paintNeedles()];
  for (let last = mipmaps[0]!; last.width > 1 || last.height > 1; ) mipmaps.push((last = shrinkByHalf(last)));
  const base = mipmaps[0]!;
  const texture = new DataTexture(base.data, base.width, base.height, RGBAFormat);
  texture.mipmaps = mipmaps;
  texture.generateMipmaps = false;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.wrapT = RepeatWrapping;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}
