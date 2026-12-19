import * as THREE from 'three';
import { createSeededRng } from '../assets/rng';

/**
 * A row of drooping fir boughs under snow, tiling along u: trunk side at the top, ragged needle tips at the bottom.
 * Color and outline are painted on two canvases, so the gaps keep a needle color and mipmaps get no fringe.
 */

const SIZE = 512;
/** Boughs in one tile of the texture. */
export const BOUGHS_PER_TILE = 4;

function createContext(): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('2D canvas unavailable');
  return context;
}

export function paintSnowyBoughTexture(): THREE.DataTexture {
  const color = createContext(), outline = createContext();
  const rng = createSeededRng(17);
  color.fillStyle = '#14291d';
  color.fillRect(0, 0, SIZE, SIZE);
  outline.fillStyle = '#000';
  outline.fillRect(0, 0, SIZE, SIZE);
  outline.fillStyle = '#fff';
  outline.fillRect(0, 0, SIZE, SIZE * 0.5);

  /** Draws on both canvases, and again one tile to each side so the row wraps. */
  const stroke = (x: number, y: number, dx: number, dy: number, width: number, style: string): void => {
    for (const [context, strokeStyle] of [[color, style], [outline, '#fff']] as const) {
      context.strokeStyle = strokeStyle;
      context.lineCap = 'round';
      context.lineWidth = width;
      for (const shift of [-SIZE, 0, SIZE]) {
        context.beginPath();
        context.moveTo(x + shift, y);
        context.lineTo(x + dx + shift, y + dy);
        context.stroke();
      }
    }
  };

  const spacing = SIZE / BOUGHS_PER_TILE;
  for (let bough = 0; bough < BOUGHS_PER_TILE; bough++) {
    const ridgeX = (bough + 0.5) * spacing + rng.range(-12, 12);
    const reach = SIZE * rng.range(0.82, 0.93);
    /** Half width of the bough at `t` (0 trunk, 1 tip). */
    const measureSpread = (t: number): number => spacing * 0.62 * (1 - t * t * 0.85);
    // Needle sprays hang off side twigs, shorter and tighter toward the tip.
    for (let i = 0; i < 620; i++) {
      const t = Math.sqrt(rng.next());
      const across = rng.range(-1, 1);
      const x = ridgeX + across * measureSpread(t), y = t * reach - Math.abs(across) * 22;
      const light = rng.range(0, 1) * (0.5 + 0.5 * t);
      stroke(x, y, across * rng.range(10, 24) + rng.range(-5, 5), rng.range(14, 34), rng.range(2, 3.6),
        `rgb(${Math.round(20 + 30 * light)}, ${Math.round(44 + 48 * light)}, ${Math.round(32 + 26 * light)})`);
    }
    // Snow lies along the ridge and on the side twigs: blue underneath, white on top, broken up by needles.
    for (const [shade, lift, scale] of [['#8fa6c4', 9, 1.08], ['#dfe8f5', 0, 1], ['#ffffff', -5, 0.62]] as const) {
      const snowRng = createSeededRng(100 + bough);
      for (let i = 0; i < 120; i++) {
        const t = snowRng.range(0.08, 0.9) ** 0.85, across = snowRng.range(-1, 1) * (1 - 0.35 * t);
        const x = ridgeX + across * measureSpread(t) * 0.82, y = t * reach - Math.abs(across) * 22 + lift;
        const size = snowRng.range(9, 27) * (1 - 0.5 * t) * (1 - 0.35 * Math.abs(across)) * scale;
        stroke(x, y, across * size * 1.5, size * 0.6, size, shade);
      }
    }
  }

  const image = color.getImageData(0, 0, SIZE, SIZE);
  const mask = outline.getImageData(0, 0, SIZE, SIZE);
  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let row = 0; row < SIZE; row++) {
    for (let column = 0; column < SIZE; column++) {
      // Texture rows run bottom-up.
      const from = (row * SIZE + column) * 4, to = ((SIZE - 1 - row) * SIZE + column) * 4;
      data.set([image.data[from]!, image.data[from + 1]!, image.data[from + 2]!, mask.data[from]!], to);
    }
  }
  const texture = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}
