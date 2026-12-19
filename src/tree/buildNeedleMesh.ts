import { BufferAttribute, BufferGeometry, Color, DoubleSide, Mesh, MeshDepthMaterial, MeshStandardMaterial, Vector3 } from 'three';
import { buildCutoutEdgesGlsl } from '../lighting/cutoutEdgesGlsl';
import { createSeededRandom } from '../random';
import { computeConeOcclusion, computeLimbFrame, samplePolylineAt, type Limb, type TreeSkeleton } from './generateTreeSkeleton';
import {
  COMB_ALPHA_TEST, COMB_BRIGHTNESS, COMB_NEEDLE_LENGTH, COMB_NEEDLES_PER_METER, COMB_TILE_LENGTH, paintNeedleCombTexture,
} from './paintNeedleCombTexture';

/**
 * Needles are textured strips along each twig: a comb of needles per wing, four wings around the twig.
 * About 20 needles per 8 triangles, where modelling each needle took 180.
 */

export interface NeedleDensity {
  /** Twig length (m) between two bends of the strips. */
  segmentLength: number;
}

export const NEEDLE_DENSITY_PRESETS = {
  low: { segmentLength: 0.045 },
  medium: { segmentLength: 0.026 },
  high: { segmentLength: 0.016 },
} satisfies Record<string, NeedleDensity>;

interface Wing {
  side: -1 | 1;
  /** Angle above the twig's flat spray, in radians. */
  elevation: number;
  /** Texture u at the twig and at the needle tips. */
  rootU: number;
  tipU: number;
}

// Fir needles comb out flat to both sides; fewer stand up from the twig's top.
const WINGS: readonly Wing[] = [
  { side: -1, elevation: 0.14, rootU: 0, tipU: 0.5 },
  { side: 1, elevation: 0.14, rootU: 0, tipU: 0.5 },
  { side: -1, elevation: 0.95, rootU: 1, tipU: 0.5 },
  { side: 1, elevation: 0.95, rootU: 1, tipU: 0.5 },
];

const MATURE_GREEN = new Color('#1e3d24');
const FRESH_GREEN = new Color('#4d7d3c');

function measureLimbLength(limb: Limb): number {
  let length = 0;
  for (let i = 1; i < limb.points.length; i++) length += limb.points[i]!.distanceTo(limb.points[i - 1]!);
  return length;
}

function buildNeedleStrips(skeleton: TreeSkeleton, density: NeedleDensity): { geometry: BufferGeometry; needleCount: number } {
  const positions: number[] = [], normals: number[] = [], uvs: number[] = [], colors: number[] = [], indices: number[] = [];
  const random = createSeededRandom(99);
  const station = new Vector3(), tangent = new Vector3(), up = new Vector3(), side = new Vector3();
  const outward = new Vector3(), needle = new Vector3(), root = new Vector3(), tip = new Vector3(), normal = new Vector3();
  const color = new Color();
  let needleLength = 0;

  for (const limb of skeleton.limbs) {
    if (limb.needleStart >= 1) continue;
    const limbLength = measureLimbLength(limb);
    const start = limb.needleStart * limbLength;
    const segments = Math.max(1, Math.round((limbLength - start) / density.segmentLength));
    needleLength += limbLength - start;
    const offsets = WINGS.map(() => random.next());

    for (let ring = 0; ring <= segments; ring++) {
      const distance = start + ((limbLength - start) * ring) / segments;
      const s = distance / limbLength;
      const scaledIndex = samplePolylineAt(limb.points, s, station, tangent);
      computeLimbFrame(tangent, up, side);
      const twigRadius = limb.radii[Math.floor(scaledIndex)] ?? 0.001;
      const nearTip = Math.max(0, (s - 0.82) / 0.18); // this year's growth: shorter, lighter
      const isTreeTop = station.y / skeleton.shape.height > 0.85;
      const length = COMB_NEEDLE_LENGTH * (1 - nearTip * 0.35) * (isTreeTop ? 0.8 : 1) * (limb.order === 1 ? 1.08 : 1);
      color.copy(MATURE_GREEN).lerp(FRESH_GREEN, nearTip * 0.85 + random.range(0, 0.12));
      color.offsetHSL(random.centered() * 0.008, random.centered() * 0.04, random.centered() * 0.012);
      color.multiplyScalar(computeConeOcclusion(skeleton, station));

      WINGS.forEach((wing, w) => {
        const elevation = wing.elevation + random.centered() * 0.2;
        outward.copy(up).multiplyScalar(Math.sin(elevation)).addScaledVector(side, wing.side * Math.cos(elevation));
        const angleFromTwig = (1 - nearTip * nearTip * 0.75) * random.range(1.02, 1.18);
        needle.copy(tangent).multiplyScalar(Math.cos(angleFromTwig)).addScaledVector(outward, Math.sin(angleFromTwig));
        needle.y += 0.12; // slight upward sweep
        needle.normalize();
        root.copy(station).addScaledVector(outward, twigRadius);
        tip.copy(root).addScaledVector(needle, length);
        // The wing's top: where its needles' glossy faces look.
        normal.crossVectors(tangent, needle).normalize();
        if (normal.dot(up) < 0) normal.negate();

        const v = distance / COMB_TILE_LENGTH + offsets[w]!;
        positions.push(root.x, root.y, root.z, tip.x, tip.y, tip.z);
        normals.push(normal.x, normal.y, normal.z, normal.x, normal.y, normal.z);
        uvs.push(wing.rootU, v, wing.tipU, v);
        colors.push(color.r, color.g, color.b, color.r, color.g, color.b);
        if (ring === segments) return;
        const a = positions.length / 3 - 2, b = a + 1, c = a + WINGS.length * 2, d = c + 1;
        // Front faces look up, so the shader can tell the silver undersides.
        const isFrontUp = normal.dot(needle.clone().cross(tangent)) > 0;
        if (isFrontUp) indices.push(a, b, c, b, d, c);
        else indices.push(a, c, b, b, c, d);
      });
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return { geometry, needleCount: Math.round(needleLength * COMB_NEEDLES_PER_METER) };
}

function createNeedleMaterial(): MeshStandardMaterial {
  const material = new MeshStandardMaterial({
    map: paintNeedleCombTexture(),
    color: new Color().setScalar(0.9 / COMB_BRIGHTNESS),
    vertexColors: true,
    roughness: 0.48,
    metalness: 0,
    side: DoubleSide,
    alphaTest: COMB_ALPHA_TEST,
    alphaToCoverage: true, // MSAA cuts the outlines: no sorting, no blending
  });
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_fragment>', '  vec4 comb = texture2D(map, vMapUv);\n  diffuseColor *= vec4(comb.rrr, comb.a);')
      // Every needle catches the light at its own angle, or a wing would glint as one sheet.
      .replace('#include <normal_fragment_maps>', `
  vec3 alongTwig = dFdy(-vViewPosition) * dFdx(vMapUv.x) - dFdx(-vViewPosition) * dFdy(vMapUv.x);
  normal = normalize(normal + alongTwig / max(length(alongTwig), 1e-9) * (comb.g - 0.5) * 1.6);`)
      // Undersides carry the silver stomatal bands of a fir.
      .replace('#include <color_fragment>', '#include <color_fragment>\n  if (!gl_FrontFacing) diffuseColor.rgb *= vec3(0.95, 1.2, 1.2);')
      .replace('#include <alphatest_fragment>', buildCutoutEdgesGlsl(1.7));
  };
  return material;
}

/**
 * A shadow texel spans several needles: the usual 0.5 cutoff would leave only bare twigs in the shadow.
 * three forces that cutoff on alphaToCoverage materials, so ours sits in the shader.
 */
function createNeedleShadowMaterial(needles: MeshStandardMaterial): MeshDepthMaterial {
  const material = new MeshDepthMaterial({ map: needles.map, alphaTest: COMB_ALPHA_TEST });
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <alphatest_fragment>', 'if (diffuseColor.a < 0.2) discard;');
  };
  return material;
}

export function buildNeedleMesh(skeleton: TreeSkeleton, density: NeedleDensity): { mesh: Mesh<BufferGeometry, MeshStandardMaterial>; needleCount: number } {
  const { geometry, needleCount } = buildNeedleStrips(skeleton, density);
  const material = createNeedleMaterial();
  const mesh = new Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.customDepthMaterial = createNeedleShadowMaterial(material);
  mesh.receiveShadow = false;
  mesh.name = 'needles';
  return { mesh, needleCount };
}
