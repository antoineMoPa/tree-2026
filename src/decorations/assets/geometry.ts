// Geometry factories. Each one builds the same shape at two densities that share one UV
// parameterization, so the high source and the low game mesh map texel-for-texel when baking.
import * as THREE from 'three';
import type { ReliefFn } from './relief';

export type DetailLevel = 'low' | 'high';
export type GeometryFactory = (detail: DetailLevel) => THREE.BufferGeometry;

/** Factories marked bakeable carry extra detail at 'high'. Static ones return the same mesh at both levels. */
export interface ShapeFactory {
  build: GeometryFactory;
  bakeable: boolean;
}

const clampSegments = (n: number, min: number, max: number) => Math.max(min, Math.min(max, Math.ceil(n)));

export function displaceGeometryAlongNormals(geometry: THREE.BufferGeometry, relief: ReliefFn): THREE.BufferGeometry {
  const pos = geometry.getAttribute('position') as THREE.BufferAttribute;
  const nor = geometry.getAttribute('normal') as THREE.BufferAttribute;
  const uvs = geometry.getAttribute('uv') as THREE.BufferAttribute | undefined;
  const p = new THREE.Vector3(), n = new THREE.Vector3(), uv = new THREE.Vector2();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    n.fromBufferAttribute(nor, i);
    if (uvs) uv.fromBufferAttribute(uvs, i);
    const d = relief(p, n, uv);
    pos.setXYZ(i, p.x + n.x * d, p.y + n.y * d, p.z + n.z * d);
  }
  pos.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

function finishHighGeometry(geometry: THREE.BufferGeometry, relief?: ReliefFn): THREE.BufferGeometry {
  return relief ? displaceGeometryAlongNormals(geometry, relief) : geometry;
}

export function createStaticFactory(makeGeometry: () => THREE.BufferGeometry): ShapeFactory {
  return { build: () => makeGeometry(), bakeable: false };
}

export function createBoxFactory(w: number, h: number, d: number, relief?: ReliefFn, density = 10): ShapeFactory {
  return {
    bakeable: true,
    build: (detail) => {
      if (detail === 'low') return new THREE.BoxGeometry(w, h, d);
      const g = new THREE.BoxGeometry(w, h, d,
        clampSegments(w * density, 2, 120), clampSegments(h * density, 2, 120), clampSegments(d * density, 2, 120));
      return finishHighGeometry(g, relief);
    },
  };
}

/** A box whose game mesh is already subdivided (about one quad per `cmPerSegment`): it can carry per-vertex baked occlusion and deform smoothly. */
export function createSegmentedBoxFactory(w: number, h: number, d: number, cmPerSegment: number): ShapeFactory {
  const segments = (size: number) => clampSegments(size / cmPerSegment, 1, 64);
  return createStaticFactory(() => new THREE.BoxGeometry(w, h, d, segments(w), segments(h), segments(d)));
}

export interface CylinderOptions {
  radiusTop: number;
  radiusBottom: number;
  height: number;
  lowRadial: number;
  openEnded?: boolean;
  relief?: ReliefFn;
  highRadial?: number;
  heightDensity?: number;
}

export function createCylinderFactory(o: CylinderOptions): ShapeFactory {
  return {
    bakeable: true,
    build: (detail) => {
      if (detail === 'low') return new THREE.CylinderGeometry(o.radiusTop, o.radiusBottom, o.height, o.lowRadial, 1, o.openEnded ?? false);
      const g = new THREE.CylinderGeometry(o.radiusTop, o.radiusBottom, o.height, o.highRadial ?? 96,
        clampSegments(o.height * (o.heightDensity ?? 10), 2, 160), o.openEnded ?? false);
      return finishHighGeometry(g, o.relief);
    },
  };
}

export function createSphereFactory(radius: number, lowWidth: number, lowHeight: number, relief?: ReliefFn,
  thetaLength = Math.PI): ShapeFactory {
  return {
    bakeable: true,
    build: (detail) => {
      if (detail === 'low') return new THREE.SphereGeometry(radius, lowWidth, lowHeight, 0, Math.PI * 2, 0, thetaLength);
      return finishHighGeometry(new THREE.SphereGeometry(radius, 128, 96, 0, Math.PI * 2, 0, thetaLength), relief);
    },
  };
}

export function createTorusFactory(radius: number, tube: number, lowRadial: number, lowTubular: number,
  relief?: ReliefFn, arc = Math.PI * 2): ShapeFactory {
  return {
    bakeable: true,
    build: (detail) => detail === 'low'
      ? new THREE.TorusGeometry(radius, tube, lowRadial, lowTubular, arc)
      : finishHighGeometry(new THREE.TorusGeometry(radius, tube, 24, 160, arc), relief),
  };
}

/** Catmull-Rom resampling that keeps every original point at its original index fraction, so lathe v stays aligned. */
function resampleProfileKeepingParameter(points: THREE.Vector2[], subdivisions: number): THREE.Vector2[] {
  const curve = new THREE.SplineCurve(points);
  const out: THREE.Vector2[] = [];
  const total = (points.length - 1) * subdivisions;
  for (let i = 0; i <= total; i++) out.push(curve.getPoint(i / total));
  return out;
}

export function createLatheFactory(profile: THREE.Vector2[], lowSegments: number, relief?: ReliefFn,
  highSegments = 96, subdivisions = 8): ShapeFactory {
  return {
    bakeable: true,
    build: (detail) => detail === 'low'
      ? new THREE.LatheGeometry(profile, lowSegments)
      : finishHighGeometry(new THREE.LatheGeometry(resampleProfileKeepingParameter(profile, subdivisions), highSegments), relief),
  };
}

export function createTubeFactory(curve: THREE.Curve<THREE.Vector3>, lowTubular: number, radius: number,
  lowRadial: number, closed = false, relief?: ReliefFn): ShapeFactory {
  return {
    bakeable: true,
    build: (detail) => detail === 'low'
      ? new THREE.TubeGeometry(curve, lowTubular, radius, lowRadial, closed)
      : finishHighGeometry(new THREE.TubeGeometry(curve, lowTubular * 8, radius, 24, closed), relief),
  };
}

export interface StripFrame {
  point: THREE.Vector3;
  across: THREE.Vector3;
}

/** A flat band (ribbon) following frameAt(t). uv.x runs along the band, uv.y across it. */
function buildStripGeometry(frameAt: (t: number) => StripFrame, width: number, segments: number,
  acrossSegments: number): THREE.BufferGeometry {
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const { point, across } = frameAt(t);
    for (let j = 0; j <= acrossSegments; j++) {
      const v = j / acrossSegments;
      const o = (v - 0.5) * width;
      positions.push(point.x + across.x * o, point.y + across.y * o, point.z + across.z * o);
      uvs.push(t, v);
    }
  }
  const row = acrossSegments + 1;
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < acrossSegments; j++) {
      const a = i * row + j, b = a + row;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

export function createStripFactory(frameAt: (t: number) => StripFrame, width: number, lowSegments: number,
  relief?: ReliefFn): ShapeFactory {
  return {
    bakeable: true,
    build: (detail) => detail === 'low'
      ? buildStripGeometry(frameAt, width, lowSegments, 1)
      : finishHighGeometry(buildStripGeometry(frameAt, width, lowSegments * 10, 16), relief),
  };
}

/** A closed 2D profile (cm) swept along a path with a fixed up vector: rails, trims. Hard edges, no bake. */
export function createSweptProfileGeometry(path: THREE.Vector3[], profile: THREE.Vector2[], closedPath: boolean): THREE.BufferGeometry {
  const up = new THREE.Vector3(0, 1, 0);
  const frames = path.map((p, i) => {
    const prev = path[closedPath ? (i - 1 + path.length) % path.length : Math.max(0, i - 1)]!;
    const next = path[closedPath ? (i + 1) % path.length : Math.min(path.length - 1, i + 1)]!;
    const tangent = next.clone().sub(prev).normalize();
    return { p, side: new THREE.Vector3().crossVectors(tangent, up).normalize() };
  });
  const ringCount = closedPath ? path.length + 1 : path.length;
  const positions: number[] = [];
  const indices: number[] = [];
  for (let e = 0; e < profile.length; e++) {
    const a = profile[e]!, b = profile[(e + 1) % profile.length]!;
    const base = positions.length / 3;
    for (let r = 0; r < ringCount; r++) {
      const f = frames[r % path.length]!;
      for (const q of [a, b]) {
        positions.push(f.p.x + f.side.x * q.x, f.p.y + q.y, f.p.z + f.side.z * q.x);
      }
    }
    for (let r = 0; r < ringCount - 1; r++) {
      const i0 = base + r * 2, i1 = i0 + 2;
      indices.push(i0, i0 + 1, i1, i1, i0 + 1, i1 + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/** A triangular prism (gable end, cowcatcher wedge): triangle in XY extruded along Z, centered. */
export function createPrismGeometry(base: number, height: number, depth: number, apexOffset = 0): THREE.BufferGeometry {
  const shape = new THREE.Shape([
    new THREE.Vector2(-base / 2, 0), new THREE.Vector2(base / 2, 0), new THREE.Vector2(apexOffset, height),
  ]);
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  g.translate(0, 0, -depth / 2);
  return g;
}

/** Applies the same position deform (bend, sag, squash) to both densities, then refreshes normals. */
export function createDeformedFactory(base: ShapeFactory, deform: (p: THREE.Vector3) => void): ShapeFactory {
  return {
    bakeable: base.bakeable,
    build: (detail) => {
      const g = base.build(detail);
      const pos = g.getAttribute('position') as THREE.BufferAttribute;
      const p = new THREE.Vector3();
      for (let i = 0; i < pos.count; i++) {
        deform(p.fromBufferAttribute(pos, i));
        pos.setXYZ(i, p.x, p.y, p.z);
      }
      g.computeVertexNormals();
      return g;
    },
  };
}
