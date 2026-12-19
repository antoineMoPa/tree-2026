import * as THREE from 'three';
import { createGlowPool } from '../materials';
import type { PartKit } from '../parts';

/**
 * A Scandinavian paper star (julstjärna) lit from inside, fixed flat on the gable: seven long folded points,
 * each with a raised ridge and punched holes the light shines through. Units: cm.
 */

const POINTS = 7;
/** Radius of the valleys between points, against the tips'. */
const VALLEY_RATIO = 0.4;
const TEXTURE_SIZE = 512;

function placeOnStar(angle: number, radius: number): [number, number] {
  return [Math.sin(angle) * radius, Math.cos(angle) * radius];
}

/** Front half of the folded star: the center and the ridges stand out, tips and valleys touch z = 0. */
function buildFoldedStarGeometry(radius: number, thickness: number): THREE.BufferGeometry {
  const positions: number[] = [], uvs: number[] = [];
  const pushVertex = (x: number, y: number, z: number): void => {
    positions.push(x * radius, y * radius, z);
    uvs.push(x / 2 + 0.5, y / 2 + 0.5);
  };
  const step = (Math.PI * 2) / POINTS;
  for (let i = 0; i < POINTS; i++) {
    const tip = placeOnStar(i * step, 1);
    const left = placeOnStar((i - 0.5) * step, VALLEY_RATIO), right = placeOnStar((i + 0.5) * step, VALLEY_RATIO);
    pushVertex(0, 0, thickness); pushVertex(...tip, 0); pushVertex(...left, 0);
    pushVertex(0, 0, thickness); pushVertex(...right, 0); pushVertex(...tip, 0);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  return geometry;
}

/** The lamp seen through the paper: hot center, one shaded facet per point, bright punched holes. */
function paintLitPaperTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = TEXTURE_SIZE;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('2D canvas unavailable');
  const half = TEXTURE_SIZE / 2;
  const glow = context.createRadialGradient(half, half, 0, half, half, half);
  glow.addColorStop(0, '#ffe9b8');
  glow.addColorStop(0.3, '#ffc163');
  glow.addColorStop(0.65, '#f08a2c');
  glow.addColorStop(1, '#c8581a');
  context.fillStyle = glow;
  context.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);

  const step = (Math.PI * 2) / POINTS;
  const toCanvas = ([x, y]: [number, number]): [number, number] => [half + x * half, half - y * half];
  const punchHole = (angle: number, radius: number, size: number): void => {
    context.beginPath();
    context.arc(...toCanvas(placeOnStar(angle, radius)), size * half, 0, Math.PI * 2);
    context.fill();
  };
  for (let i = 0; i < POINTS; i++) {
    const angle = i * step;
    // The fold: the facet on one side of the ridge is dimmer.
    context.fillStyle = 'rgba(120, 30, 5, 0.42)';
    context.beginPath();
    context.moveTo(half, half);
    context.lineTo(...toCanvas(placeOnStar(angle, 1)));
    context.lineTo(...toCanvas(placeOnStar(angle + step / 2, VALLEY_RATIO)));
    context.fill();
    context.fillStyle = '#fff6dc';
    for (const side of [-1, 1]) {
      punchHole(angle + side * 0.16, 0.34, 0.026);
      punchHole(angle + side * 0.11, 0.46, 0.022);
      punchHole(angle + side * 0.07, 0.58, 0.017);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** Fixes the star on a gable wall (local z = 0, facing +z), centered on the origin. */
export function addPaperStar(kit: PartKit, parent: THREE.Object3D, radius: number): THREE.Group {
  const star = new THREE.Group();
  star.name = 'paper_star';
  parent.add(star);
  const paper = new THREE.MeshStandardMaterial({
    color: '#5a2a12', emissive: '#ffffff', emissiveMap: paintLitPaperTexture(), emissiveIntensity: 1.35, roughness: 0.8, flatShading: true,
  });
  const thickness = radius * 0.26;
  kit.addPart(star, { bakeable: false, build: () => buildFoldedStarGeometry(radius, thickness) }, paper,
    { name: 'paper_star', position: [0, 0, 0.08], castShadow: false });
  // The wall behind catches its light.
  const halo = createGlowPool('#ffb35c', radius * 1.9, 0.5);
  halo.rotation.x = 0;
  halo.position.z = 0.05;
  star.add(halo);
  return star;
}
