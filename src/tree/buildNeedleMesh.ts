import {
  BufferAttribute,
  BufferGeometry,
  Color,
  InstancedBufferAttribute,
  InstancedMesh,
  MeshStandardMaterial,
  Vector3,
} from 'three';
import { createSeededRandom } from '../random';
import { computeConeOcclusion, computeLimbFrame, samplePolylineAt, type TreeSkeleton } from './generateTreeSkeleton';

/**
 * Needles are real geometry: one small flattened, slightly curved prism instanced
 * a few hundred thousand times in a single draw call. Lighting, silhouettes and
 * shadows then come out right from every angle, unlike alpha cards.
 */

export interface NeedleDensity {
  /** Distance between needle stations along a twig, in meters. */
  stationSpacing: number;
  needlesPerStation: number;
}

export const NEEDLE_DENSITY_PRESETS = {
  low: { stationSpacing: 0.004, needlesPerStation: 2 },
  medium: { stationSpacing: 0.0026, needlesPerStation: 2 },
  high: { stationSpacing: 0.0018, needlesPerStation: 2 },
} satisfies Record<string, NeedleDensity>;

// Top faces: glossy dark green. Undersides: the silver stomatal bands of a fir.
const NEEDLE_TOP_TINT = new Color(1, 1, 1);
const NEEDLE_UNDERSIDE_TINT = new Color(1.5, 1.85, 1.75);

/**
 * Unit needle along +Y (base at 0, tip at 1). Cross-section is a flat triangle in XZ:
 * one wide top face toward +Z, two narrow undersides. 9 flat-shaded triangles.
 */
function buildUnitNeedleGeometry(): BufferGeometry {
  const ringHeights = [0, 0.72] as const;
  const ringScales = [0.65, 1] as const;
  const bendAt = (y: number): number => 0.09 * y * y; // curves toward the top side
  const section: Array<[number, number]> = [
    [0.5, 0.2],
    [-0.5, 0.2],
    [0, -0.45],
  ];
  const ring = (level: 0 | 1): Vector3[] =>
    section.map(([x, z]) => {
      const y = ringHeights[level];
      return new Vector3(x * ringScales[level], y, z * ringScales[level] + bendAt(y));
    });
  const base = ring(0);
  const middle = ring(1);
  const tip = new Vector3(0, 1, bendAt(1));

  const positions: number[] = [];
  const colors: number[] = [];
  const pushTriangle = (a: Vector3, b: Vector3, c: Vector3, isTopFace: boolean): void => {
    for (const p of [a, b, c]) {
      positions.push(p.x, p.y, p.z);
      // Darker near the base where needles overlap.
      const lengthShade = 0.72 + 0.28 * p.y;
      const tint = isTopFace ? NEEDLE_TOP_TINT : NEEDLE_UNDERSIDE_TINT;
      colors.push(tint.r * lengthShade, tint.g * lengthShade, tint.b * lengthShade);
    }
  };
  for (let side = 0; side < 3; side++) {
    const next = (side + 1) % 3;
    const isTopFace = side === 0; // the face between +X and -X at z = +0.2
    pushTriangle(base[side]!, middle[side]!, base[next]!, isTopFace);
    pushTriangle(middle[side]!, middle[next]!, base[next]!, isTopFace);
    pushTriangle(middle[side]!, tip, middle[next]!, isTopFace);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
  geometry.computeVertexNormals();
  return geometry;
}

interface NeedleBuffers {
  matrices: Float32Array;
  colors: Float32Array;
  count: number;
}

function estimateNeedleCount(skeleton: TreeSkeleton, density: NeedleDensity): number {
  let total = 0;
  for (const limb of skeleton.limbs) {
    if (limb.needleStart >= 1) continue;
    let length = 0;
    for (let i = 1; i < limb.points.length; i++) length += limb.points[i]!.distanceTo(limb.points[i - 1]!);
    total += Math.ceil((length * (1 - limb.needleStart)) / density.stationSpacing + 1) * density.needlesPerStation;
  }
  return total;
}

function placeNeedles(skeleton: TreeSkeleton, density: NeedleDensity): NeedleBuffers {
  const capacity = estimateNeedleCount(skeleton, density);
  const matrices = new Float32Array(capacity * 16);
  const colors = new Float32Array(capacity * 3);
  const random = createSeededRandom(99);
  const { shape } = skeleton;

  const station = new Vector3();
  const tangent = new Vector3();
  const up = new Vector3();
  const side = new Vector3();
  const outward = new Vector3();
  const axisY = new Vector3();
  const axisX = new Vector3();
  const axisZ = new Vector3();
  const color = new Color();
  const matureGreen = new Color('#1e3d24');
  const freshGreen = new Color('#4d7d3c');
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  let count = 0;
  let phase = 0;

  for (const limb of skeleton.limbs) {
    if (limb.needleStart >= 1) continue;
    let limbLength = 0;
    for (let i = 1; i < limb.points.length; i++) limbLength += limb.points[i]!.distanceTo(limb.points[i - 1]!);
    const startDistance = limb.needleStart * limbLength;

    for (let distance = startDistance; distance <= limbLength && count < capacity; distance += density.stationSpacing) {
      const s = distance / limbLength;
      const scaledIndex = samplePolylineAt(limb.points, s, station, tangent);
      computeLimbFrame(tangent, up, side);
      const twigRadius = limb.radii[Math.floor(scaledIndex)] ?? 0.001;
      const nearTip = Math.max(0, (s - 0.82) / 0.18); // this year's growth: shorter, lighter
      const heightRatio = station.y / shape.height;

      const occlusion = computeConeOcclusion(skeleton, station);

      for (let n = 0; n < density.needlesPerStation && count < capacity; n++) {
        phase += goldenAngle + random.centered() * 0.4;
        let upComponent = Math.cos(phase);
        let sideComponent = Math.sin(phase);
        // Fir needles on the underside twist to the sides, giving the flat "comb" spray.
        if (upComponent < 0) {
          upComponent *= -0.25;
          sideComponent = Math.sign(sideComponent || 1) * Math.sqrt(1 - upComponent * upComponent);
        }
        outward.copy(up).multiplyScalar(upComponent).addScaledVector(side, sideComponent).normalize();

        const angleFromTwig = (1 - nearTip * 0.55) * random.range(0.95, 1.25);
        axisY.copy(tangent).multiplyScalar(Math.cos(angleFromTwig)).addScaledVector(outward, Math.sin(angleFromTwig));
        axisY.y += 0.12; // slight upward sweep
        axisY.normalize();

        const length =
          random.range(0.019, 0.027) * (1 - nearTip * 0.35) * (heightRatio > 0.85 ? 0.8 : 1) * (limb.order === 1 ? 1.08 : 1);
        const width = 0.0017;
        const thickness = 0.0007;

        // Flat top face toward the twig's "up" so sprays catch the light from above.
        axisZ.copy(up).addScaledVector(axisY, -up.dot(axisY));
        if (axisZ.lengthSq() < 1e-6) axisZ.copy(side);
        axisZ.normalize();
        axisX.crossVectors(axisY, axisZ).normalize();

        const m = count * 16;
        const px = station.x + outward.x * twigRadius;
        const py = station.y + outward.y * twigRadius;
        const pz = station.z + outward.z * twigRadius;
        matrices.set(
          [
            axisX.x * width, axisX.y * width, axisX.z * width, 0,
            axisY.x * length, axisY.y * length, axisY.z * length, 0,
            axisZ.x * thickness, axisZ.y * thickness, axisZ.z * thickness, 0,
            px, py, pz, 1,
          ],
          m,
        );

        color.copy(matureGreen).lerp(freshGreen, nearTip * 0.85 + random.range(0, 0.12));
        color.offsetHSL(random.centered() * 0.012, random.centered() * 0.05, random.centered() * 0.02);
        color.multiplyScalar(occlusion * random.range(0.85, 1.1));
        colors[count * 3] = color.r;
        colors[count * 3 + 1] = color.g;
        colors[count * 3 + 2] = color.b;
        count++;
      }
    }
  }
  return { matrices, colors, count };
}

export function buildNeedleMesh(skeleton: TreeSkeleton, density: NeedleDensity): InstancedMesh {
  const { matrices, colors, count } = placeNeedles(skeleton, density);
  const material = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.48,
    metalness: 0,
  });
  const mesh = new InstancedMesh(buildUnitNeedleGeometry(), material, count);
  mesh.instanceMatrix = new InstancedBufferAttribute(matrices.subarray(0, count * 16), 16);
  mesh.instanceColor = new InstancedBufferAttribute(colors.subarray(0, count * 3), 3);
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  mesh.name = 'needles';
  mesh.computeBoundingSphere();
  return mesh;
}
