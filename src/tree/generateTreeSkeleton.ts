import { Vector3 } from 'three';
import { createSeededRandom, type SeededRandom } from '../random';

/**
 * Procedural fir skeleton (Fraser / Nordmann style):
 * trunk -> whorls of main branches -> flat sprays of side shoots -> small twigs.
 * Every limb is a polyline with a radius per point; needles grow on the outer part.
 */

export type LimbOrder = 0 | 1 | 2 | 3;

export interface Limb {
  order: LimbOrder;
  points: Vector3[];
  radii: number[];
  /** Fraction of the limb length where needles start (1 = no needles). */
  needleStart: number;
  /** 0..1 height of the limb base on the tree, used for shading and needle size. */
  treeHeightRatio: number;
}

export interface TreeShape {
  height: number;
  /** Radius of the cone at the lowest whorl. */
  baseRadius: number;
  lowestWhorlHeight: number;
  trunkBaseRadius: number;
  /** Walls the branches bend along instead of passing through (tree-local coordinates). */
  wallLimits?: WallLimits;
}

export interface WallLimits {
  minX: number;
  minZ: number;
}

export interface TreeSkeleton {
  shape: TreeShape;
  limbs: Limb[];
}

export const DEFAULT_TREE_SHAPE: TreeShape = {
  height: 2.15,
  baseRadius: 0.74,
  lowestWhorlHeight: 0.34,
  trunkBaseRadius: 0.042,
};

const UP = new Vector3(0, 1, 0);

interface PathOptions {
  start: Vector3;
  direction: Vector3;
  length: number;
  segmentLength: number;
  /** Downward bend accumulated over the length (gravity). */
  droop: number;
  /** Upward bend in the last quarter (fir branch tips turn up). */
  tipUpturn: number;
  /** Direction the limb curls toward (e.g. the parent's direction). */
  curlTarget?: Vector3;
  curlAmount?: number;
  wobble: number;
  random: SeededRandom;
  wallLimits?: WallLimits;
}

/** Clamps a growing point to the walls and turns the limb to slide along them, like a tree pushed into a corner. */
function deflectAlongWalls(cursor: Vector3, direction: Vector3, limits: WallLimits | undefined): void {
  if (!limits) return;
  if (cursor.x < limits.minX) {
    cursor.x = limits.minX;
    direction.x = Math.abs(direction.x) * 0.2;
    direction.normalize();
  }
  if (cursor.z < limits.minZ) {
    cursor.z = limits.minZ;
    direction.z = Math.abs(direction.z) * 0.2;
    direction.normalize();
  }
}

function growCurvedPath(options: PathOptions): Vector3[] {
  const { start, length, segmentLength, droop, tipUpturn, wobble, random } = options;
  const segments = Math.max(3, Math.ceil(length / segmentLength));
  const step = length / segments;
  const direction = options.direction.clone().normalize();
  const points = [start.clone()];
  const cursor = start.clone();
  const wobbleAxis = new Vector3();
  for (let i = 1; i <= segments; i++) {
    const s = i / segments;
    const current = direction.clone();
    current.y -= droop * Math.pow(s, 1.6);
    if (s > 0.7) current.y += tipUpturn * ((s - 0.7) / 0.3) ** 2;
    if (options.curlTarget && options.curlAmount) {
      current.lerp(options.curlTarget, options.curlAmount * s * s);
    }
    wobbleAxis.set(random.centered(), random.centered() * 0.5, random.centered());
    current.addScaledVector(wobbleAxis, wobble).normalize();
    cursor.addScaledVector(current, step);
    deflectAlongWalls(cursor, direction, options.wallLimits);
    points.push(cursor.clone());
  }
  return points;
}

function computeTaperedRadii(count: number, baseRadius: number, tipRadius: number): number[] {
  const radii: number[] = [];
  for (let i = 0; i < count; i++) {
    const s = i / Math.max(1, count - 1);
    radii.push(baseRadius + (tipRadius - baseRadius) * Math.pow(s, 0.8));
  }
  return radii;
}

/** Point + tangent at a fraction of a polyline, interpolated by arc length. */
export function samplePolylineAt(points: Vector3[], fraction: number, outPoint: Vector3, outTangent: Vector3): number {
  const lastIndex = points.length - 1;
  const scaled = Math.min(lastIndex - 1e-6, Math.max(0, fraction * lastIndex));
  const index = Math.floor(scaled);
  const t = scaled - index;
  const a = points[index]!;
  const b = points[index + 1]!;
  outPoint.copy(a).lerp(b, t);
  outTangent.copy(b).sub(a).normalize();
  return scaled;
}

export function computeConeRadiusAt(shape: TreeShape, height: number): number {
  const t = (height - shape.lowestWhorlHeight) / (shape.height - shape.lowestWhorlHeight);
  const clamped = Math.min(1, Math.max(0, t));
  return shape.baseRadius * Math.pow(1 - clamped, 0.92) + 0.03;
}

/**
 * Cheap baked ambient occlusion: how deep a point sits inside the foliage cone.
 * 1 at the outer surface, down to ~0.28 next to the trunk. Not applied above the leader base.
 */
export function computeConeOcclusion(skeleton: TreeSkeleton, point: Vector3): number {
  const { shape } = skeleton;
  if (point.y < shape.lowestWhorlHeight - 0.05) return 1; // bare trunk below the branches
  const coneRadius = computeConeRadiusAt(shape, point.y) + 0.04;
  const exposure = Math.min(1, Math.hypot(point.x, point.z) / coneRadius);
  return 0.28 + 0.72 * Math.pow(exposure, 1.4);
}

/** Perpendicular frame for a limb: `up` is world-up projected off the tangent. */
export function computeLimbFrame(tangent: Vector3, outUp: Vector3, outSide: Vector3): void {
  outUp.copy(UP).addScaledVector(tangent, -tangent.dot(UP));
  if (outUp.lengthSq() < 1e-6) outUp.set(1, 0, 0);
  outUp.normalize();
  outSide.crossVectors(tangent, outUp).normalize();
}

function addSideShoots(
  limbs: Limb[],
  parent: Limb,
  parentLength: number,
  childOrder: 2 | 3,
  treeHeightRatio: number,
  shape: TreeShape,
  random: SeededRandom,
): void {
  const spacing = childOrder === 2 ? 0.03 : 0.026;
  const startFraction = childOrder === 2 ? 0.14 : 0.12;
  const point = new Vector3();
  const tangent = new Vector3();
  const up = new Vector3();
  const side = new Vector3();
  let side_sign = random.chance(0.5) ? 1 : -1;
  let distance = startFraction * parentLength + random.range(0, spacing);
  while (distance < parentLength * 0.9) {
    const s = distance / parentLength;
    distance += spacing * random.range(0.75, 1.25);
    side_sign = -side_sign;
    if (random.chance(0.08)) continue; // missing shoot: keeps sprays irregular

    const scaledIndex = samplePolylineAt(parent.points, s, point, tangent);
    computeLimbFrame(tangent, up, side);

    const lengthFactor = childOrder === 2 ? 0.62 : 0.55;
    const length = parentLength * lengthFactor * Math.pow(1 - s, 0.75) * random.range(0.7, 1.1);
    if (length < 0.03) continue;

    const angle = (childOrder === 2 ? 58 : 50) * (Math.PI / 180) + random.centered() * 0.18;
    // Shoots leave the spray plane up or down a bit, so sprays have volume instead of being flat.
    const lift = childOrder === 2 ? random.range(-0.2, 0.45) : random.range(-0.35, 0.5);
    const direction = tangent
      .clone()
      .multiplyScalar(Math.cos(angle))
      .addScaledVector(side, side_sign * Math.sin(angle))
      .addScaledVector(up, lift)
      .normalize();

    const points = growCurvedPath({
      start: point,
      direction,
      length,
      segmentLength: childOrder === 2 ? 0.03 : 0.025,
      droop: 0.12 + length * 0.4,
      tipUpturn: 0.08,
      curlTarget: tangent,
      curlAmount: 0.2,
      wobble: 0.05,
      random,
      wallLimits: shape.wallLimits,
    });
    const parentRadius = parent.radii[Math.floor(scaledIndex)] ?? 0.002;
    const child: Limb = {
      order: childOrder,
      points,
      radii: computeTaperedRadii(points.length, Math.min(parentRadius * 0.7, 0.0045), 0.0009),
      needleStart: 0,
      treeHeightRatio,
    };
    limbs.push(child);
    if (childOrder === 2 && length > 0.07) {
      addSideShoots(limbs, child, length, 3, treeHeightRatio, shape, random);
    }
  }
}

function addMainBranch(
  limbs: Limb[],
  shape: TreeShape,
  height: number,
  azimuth: number,
  lengthScale: number,
  random: SeededRandom,
): void {
  const t = (height - shape.lowestWhorlHeight) / (shape.height - shape.lowestWhorlHeight);
  const elevation = (16 + 34 * t + random.centered() * 6) * (Math.PI / 180);
  const reach = computeConeRadiusAt(shape, height) * lengthScale * random.range(0.86, 1.04);
  const bottomTrim = t < 0.06 ? 0.9 : 1;
  const length = (reach * bottomTrim) / Math.cos(elevation * 0.6);
  if (length < 0.05) return;

  const trunkRadius = shape.trunkBaseRadius * (1 - height / shape.height) + 0.004;
  const direction = new Vector3(
    Math.cos(azimuth) * Math.cos(elevation),
    Math.sin(elevation),
    Math.sin(azimuth) * Math.cos(elevation),
  );
  const start = new Vector3(Math.cos(azimuth), 0, Math.sin(azimuth)).multiplyScalar(trunkRadius * 0.6);
  start.y = height;

  const points = growCurvedPath({
    start,
    direction,
    length,
    segmentLength: 0.04,
    droop: (0.75 - 0.6 * t) * Math.min(1, length / 0.5),
    tipUpturn: 0.22,
    wobble: 0.04,
    random,
    wallLimits: shape.wallLimits,
  });
  const branch: Limb = {
    order: 1,
    points,
    radii: computeTaperedRadii(points.length, Math.min(trunkRadius * 0.45, 0.004 + length * 0.009), 0.001),
    needleStart: 0.38,
    treeHeightRatio: height / shape.height,
  };
  limbs.push(branch);
  addSideShoots(limbs, branch, length, 2, branch.treeHeightRatio, shape, random);
}

export function generateTreeSkeleton(seed = 7, shape: TreeShape = DEFAULT_TREE_SHAPE): TreeSkeleton {
  const random = createSeededRandom(seed);
  const limbs: Limb[] = [];

  // Trunk, slightly leaning and wavy; its top acts as the leader and carries needles.
  const trunkPoints: Vector3[] = [];
  const trunkSegments = 24;
  for (let i = 0; i <= trunkSegments; i++) {
    const s = i / trunkSegments;
    trunkPoints.push(new Vector3(Math.sin(s * 5.1) * 0.006 * s, -0.02 + s * (shape.height + 0.02), Math.cos(s * 4.3) * 0.005 * s));
  }
  limbs.push({
    order: 0,
    points: trunkPoints,
    radii: computeTaperedRadii(trunkPoints.length, shape.trunkBaseRadius, 0.0025),
    needleStart: 0.87,
    treeHeightRatio: 0,
  });

  // Whorls get closer together near the top, like yearly growth slowing down in a cone.
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  let height = shape.lowestWhorlHeight;
  let whorlIndex = 0;
  while (height < shape.height - 0.2) {
    const t = (height - shape.lowestWhorlHeight) / (shape.height - shape.lowestWhorlHeight);
    const branchCount = Math.round(random.range(7, 9.5) - t * 2.5);
    const whorlRotation = whorlIndex * goldenAngle;
    for (let b = 0; b < branchCount; b++) {
      const azimuth = whorlRotation + (b / branchCount) * Math.PI * 2 + random.centered() * 0.35;
      addMainBranch(limbs, shape, height + random.centered() * 0.012, azimuth, 1, random);
    }
    const spacing = (0.175 - 0.07 * t) * random.range(0.88, 1.12);
    // Shorter inter-whorl branches fill the gaps between whorls.
    const fillerCount = Math.round(random.range(4, 6.5) * (1 - t * 0.5));
    for (let f = 0; f < fillerCount; f++) {
      const fillerHeight = height + spacing * random.range(0.3, 0.7);
      addMainBranch(limbs, shape, fillerHeight, random.range(0, Math.PI * 2), random.range(0.55, 0.8), random);
    }
    height += spacing;
    whorlIndex++;
  }

  // Small top whorl just under the leader tip.
  for (let b = 0; b < 4; b++) {
    addMainBranch(limbs, shape, shape.height - 0.17, b * (Math.PI / 2) + 0.4, 1.4, random);
  }

  return { shape, limbs };
}
