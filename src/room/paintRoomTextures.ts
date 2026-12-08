import { CanvasTexture, NoColorSpace, RepeatWrapping, SRGBColorSpace } from 'three';
import { createCanvas, sampleFractalNoise, sampleTileableFractalNoise, sampleTileableValueNoise, sampleValueNoise } from '../noise';
import { createSeededRandom } from '../random';

export interface FloorTextures {
  color: CanvasTexture;
  roughness: CanvasTexture;
  bump: CanvasTexture;
  /** Real-world size covered by one texture tile, in meters. */
  tileWidth: number;
  tileLength: number;
}

const PLANK_WIDTH_METERS = 0.14;
const PLANKS_PER_TILE = 8;
const TILE_LENGTH_METERS = 2.4;
const PIXELS_PER_METER = 900;

/** Oak plank floor: per-plank tone, stretched grain, ring figure, gaps and staggered end joints. */
export function paintFloorTextures(): FloorTextures {
  const width = Math.round(PLANK_WIDTH_METERS * PLANKS_PER_TILE * PIXELS_PER_METER);
  const height = Math.round(TILE_LENGTH_METERS * PIXELS_PER_METER);
  const colorCanvas = createCanvas(width, height);
  const roughCanvas = createCanvas(width, height);
  const bumpCanvas = createCanvas(width, height);
  const colorImage = colorCanvas.context.createImageData(width, height);
  const roughImage = roughCanvas.context.createImageData(width, height);
  const bumpImage = bumpCanvas.context.createImageData(width, height);
  const random = createSeededRandom(4);

  const plankPixels = width / PLANKS_PER_TILE;
  // Each column of planks has one end joint at a random offset (wraps vertically).
  const jointOffsets = Array.from({ length: PLANKS_PER_TILE }, () => random.range(0, height));
  const plankTones = Array.from({ length: PLANKS_PER_TILE * 2 }, () => random.range(-1, 1));

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const column = Math.floor(x / plankPixels);
      const inPlankX = x - column * plankPixels;
      const joint = jointOffsets[column]!;
      const pastJoint = (y - joint + height) % height;
      const segment = y >= joint ? 1 : 0;
      const tone = plankTones[column * 2 + segment]!;
      const plankSeed = column * 31 + segment * 7;

      const u = x / PIXELS_PER_METER;
      const v = y / PIXELS_PER_METER;
      const warp = sampleFractalNoise(u * 6 + plankSeed, v * 0.8, 3, plankSeed) * 2.2;
      const rings = 0.5 + 0.5 * Math.sin((u * 95 + warp * 6) + plankSeed);
      const grain = sampleFractalNoise(u * 260 + plankSeed, v * 4, 3, 11);
      const pores = sampleValueNoise(u * 900, v * 40, 5);
      const figure = Math.pow(rings, 3) * 0.22 + grain * 0.28 + pores * 0.06;

      const gapX = Math.min(inPlankX, plankPixels - inPlankX);
      const gapY = Math.min(pastJoint, height - pastJoint);
      const gap = Math.min(gapX, gapY);
      const edge = gap < 1.5 ? 0.25 : gap < 4 ? 0.75 : 1;

      const shade = (0.86 + tone * 0.07 - figure * 0.3) * edge;
      const index = (y * width + x) * 4;
      // Light natural oak.
      colorImage.data[index] = Math.max(0, Math.min(255, 222 * shade));
      colorImage.data[index + 1] = Math.max(0, Math.min(255, 178 * shade));
      colorImage.data[index + 2] = Math.max(0, Math.min(255, 128 * shade));
      colorImage.data[index + 3] = 255;

      const roughness = 0.5 + figure * 0.35 + (edge < 1 ? 0.3 : 0);
      roughImage.data[index] = roughImage.data[index + 1] = roughImage.data[index + 2] = Math.min(255, roughness * 255);
      roughImage.data[index + 3] = 255;

      const bump = edge * (0.85 + grain * 0.15);
      bumpImage.data[index] = bumpImage.data[index + 1] = bumpImage.data[index + 2] = bump * 255;
      bumpImage.data[index + 3] = 255;
    }
  }
  colorCanvas.context.putImageData(colorImage, 0, 0);
  roughCanvas.context.putImageData(roughImage, 0, 0);
  bumpCanvas.context.putImageData(bumpImage, 0, 0);

  const color = new CanvasTexture(colorCanvas.canvas);
  color.colorSpace = SRGBColorSpace;
  const roughness = new CanvasTexture(roughCanvas.canvas);
  roughness.colorSpace = NoColorSpace;
  const bump = new CanvasTexture(bumpCanvas.canvas);
  bump.colorSpace = NoColorSpace;
  for (const texture of [color, roughness, bump]) {
    texture.wrapS = texture.wrapT = RepeatWrapping;
    texture.anisotropy = 8;
  }
  return {
    color,
    roughness,
    bump,
    tileWidth: PLANK_WIDTH_METERS * PLANKS_PER_TILE,
    tileLength: TILE_LENGTH_METERS,
  };
}

/** Matte painted plaster: subtle trowel mottling, used as both color and bump. */
export function paintPlasterTexture(): CanvasTexture {
  const size = 512;
  const { canvas, context } = createCanvas(size, size);
  const image = context.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // The walls repeat this tile: both noises wrap at the tile's edge (8 and 200 lattice cells across).
      const n = sampleTileableFractalNoise(x / 64, y / 64, 5, size / 64, 2);
      const fine = sampleTileableValueNoise((x * 200) / size, (y * 200) / size, 200, 8);
      const value = 232 + (n - 0.5) * 26 + (fine - 0.5) * 6;
      const index = (y * size + x) * 4;
      image.data[index] = image.data[index + 1] = image.data[index + 2] = value;
      image.data[index + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  const texture = new CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.colorSpace = SRGBColorSpace;
  return texture;
}
