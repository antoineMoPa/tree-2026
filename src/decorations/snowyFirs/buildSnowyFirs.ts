import * as THREE from 'three';
import { buildCutoutEdgesGlsl } from '../../lighting/cutoutEdgesGlsl';
import { createSeededRng, type Rng } from '../assets/rng';
import { paintSnowyBoughTexture } from './paintSnowyBoughTexture';

/**
 * Snow-laden firs for the village: each one is a stack of cut-out skirts of boughs (about 200 triangles),
 * and the whole grove is one instanced draw.
 */

const TIERS = 8;
const SEGMENTS = 9;

export interface FirSpot {
  x: number;
  z: number;
  height: number;
  /** Width against a normal fir of this height; random when left out. */
  girth?: number;
}

export interface SnowyFirs {
  mesh: THREE.InstancedMesh;
  /** Shows the whole grove, or only the firs that always stand. */
  showWholeGrove(whole: boolean): void;
}

/** A fir of height 1 standing on y = 0. */
function buildFirGeometry(rng: Rng): THREE.BufferGeometry {
  const positions: number[] = [], normals: number[] = [], uvs: number[] = [], colors: number[] = [], indices: number[] = [];
  const pushVertex = (angle: number, radius: number, y: number, upward: number, u: number, v: number, light: number): void => {
    const x = Math.sin(angle), z = Math.cos(angle), length = Math.hypot(1, upward);
    positions.push(x * radius, y, z * radius);
    normals.push(x / length, upward / length, z / length);
    uvs.push(u, v);
    colors.push(light, light, light);
  };
  const connectRings = (first: number, row: number): void => {
    for (let s = 0; s < row - 1; s++) indices.push(first + s, first + row + s, first + s + 1, first + s + 1, first + row + s, first + row + s + 1);
  };

  for (let tier = 0; tier < TIERS; tier++) {
    const f = tier / (TIERS - 1);
    const radius = 0.29 * (1 - f) ** 0.9 + 0.045;
    const hem = 0.04 + 0.78 * f ** 0.92;
    const isTip = tier === TIERS - 1;
    const top = isTip ? 1 : hem + 0.13 + radius * 0.5;
    const turn = rng.range(0, Math.PI * 2);
    const tiles = f < 0.6 ? 2 : 1;
    const reach = Array.from({ length: SEGMENTS }, () => rng.range(0.86, 1.12));
    const droop = Array.from({ length: SEGMENTS }, () => rng.range(-0.018, 0.018));
    const first = positions.length / 3;
    // Three rings: at the trunk, where the boughs bend, and the ragged hem. The trunk side sits in shade.
    for (const [t, ringRadius, ringY, light] of [[0, isTip ? 0 : 0.008, top, isTip ? 1 : 0.5], [0.5, radius * 0.6, hem + (top - hem) * 0.4, 0.85], [1, radius, hem, 1]] as const) {
      for (let s = 0; s <= SEGMENTS; s++) {
        const i = s % SEGMENTS;
        const r = ringRadius * (t === 0 ? 1 : reach[i]!);
        pushVertex(turn + (s / SEGMENTS) * Math.PI * 2, r, ringY + droop[i]! * t, 1.1, (s / SEGMENTS) * tiles + tier * 0.37, isTip ? 0.75 - 0.75 * t : 1 - t, light);
      }
    }
    connectRings(first, SEGMENTS + 1);
    connectRings(first + SEGMENTS + 1, SEGMENTS + 1);
  }
  // Trunk: dark, down into the uneven snow.
  const trunk = positions.length / 3;
  for (const y of [0.3, -0.2]) for (let s = 0; s <= 5; s++) pushVertex((s / 5) * Math.PI * 2, 0.02, y, 0, 0.02, 0.97, 0.35);
  connectRings(trunk, 6);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  return geometry;
}

function createFirMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    map: paintSnowyBoughTexture(), vertexColors: true, roughness: 0.85, side: THREE.DoubleSide, alphaTest: 0.5, alphaToCoverage: true,
  });
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      // Seen from inside a skirt: the dark heart of the tree.
      .replace('#include <color_fragment>', '#include <color_fragment>\n  if (!gl_FrontFacing) diffuseColor.rgb *= 0.22;')
      .replace('#include <alphatest_fragment>', buildCutoutEdgesGlsl(1.2));
  };
  return material;
}

/** Spots in the parent's space, heights in its units. `standing` firs always show, `hidden` ones only with the whole grove. */
export function buildSnowyFirs(standing: readonly FirSpot[], hidden: readonly FirSpot[]): SnowyFirs {
  const spots = [...standing, ...hidden];
  const rng = createSeededRng(31);
  const geometry = buildFirGeometry(rng);
  const firs = new THREE.InstancedMesh(geometry, createFirMaterial(), spots.length);
  const position = new THREE.Vector3(), turn = new THREE.Quaternion(), scale = new THREE.Vector3(), matrix = new THREE.Matrix4();
  const tint = new THREE.Color();
  spots.forEach((spot, i) => {
    const girth = spot.height * (spot.girth ?? rng.range(0.86, 1.12));
    turn.setFromEuler(new THREE.Euler(rng.range(-0.03, 0.03), rng.range(0, Math.PI * 2), rng.range(-0.03, 0.03)));
    firs.setMatrixAt(i, matrix.compose(position.set(spot.x, -0.8, spot.z), turn, scale.set(girth, spot.height, girth)));
    firs.setColorAt(i, tint.setScalar(rng.range(0.86, 1)));
  });
  firs.receiveShadow = true; // their own shadows are baked into the snow: the shadow map renders once, they come and go
  firs.name = 'snowy-firs';
  firs.computeBoundingSphere(); // of the whole grove
  firs.count = standing.length;
  return {
    mesh: firs,
    showWholeGrove(whole) {
      firs.count = whole ? spots.length : standing.length;
    },
  };
}
