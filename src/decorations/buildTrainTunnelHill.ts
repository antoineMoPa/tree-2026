import * as THREE from 'three';
import { sampleFractalNoise } from '../noise';
import type { TrackPath } from './assets/kinds/train';
import { createFoamSnowMaterial } from './buildFoamSnowPatch';

/**
 * A snow hill over the back curve of the track (behind the tree stand), with a concrete
 * portal at each end. Everything is in track-local centimeters, like the train.
 *
 * The hill is a berm swept along the track: height falls off with distance from the rails.
 * Near the ends it tucks around the concrete headwalls, which hide the berm's cut edge.
 */

export interface TunnelSpan {
  /** Arc length along the track (cm) where the train enters and leaves the hill. */
  start: number;
  end: number;
}

const HILL_HEIGHT = 17;
const HILL_HALF_WIDTH = 23;
const ARCH_WIDTH = 9;
const ARCH_HEIGHT = 9.5;
const PORTAL_DEPTH = 2;
/** Headwall around the arch: narrower than the hill, so snow slopes down around its sides. */
const PORTAL_HALF_WIDTH = 10;
const PORTAL_TOP = 13;
/** Distance (cm) over which the hill ramps down to meet each portal. */
const END_RAMP = 14;
/** Height of the lining's floor: over the foam, under the ties (cm). */
const LINING_FLOOR = 0.06;
/** Depth (cm) over which the lining goes dark. */
const LINING_DARKENING = 3.5;
const LENGTH_STEPS = 90;
const WIDTH_STEPS = 28;

/**
 * Near each end, the hill tucks around the portal: beside the headwall it slopes down to the
 * ground, and over it the snow sits on the headwall's top and climbs back up behind it.
 */
function shapeHillNearPortal(height: number, d: number, distanceFromEnd: number): number {
  const ramp = THREE.MathUtils.smoothstep(distanceFromEnd, 0, END_RAMP);
  if (Math.abs(d) > PORTAL_HALF_WIDTH) return height * ramp;
  return Math.min(height, PORTAL_TOP + 0.3 + distanceFromEnd * 0.6);
}

/** Berm cross-section height at lateral offset d (cm), without the lumps. */
function computeBermProfile(d: number): number {
  const t = Math.min(1, Math.abs(d) / HILL_HALF_WIDTH);
  return HILL_HEIGHT * Math.pow(1 - t * t, 1.4);
}

interface TrackFrame {
  point: THREE.Vector3;
  tangent: THREE.Vector3;
  /** Horizontal, perpendicular to the tangent. */
  side: THREE.Vector3;
}

function sampleTrackFrame(path: TrackPath, s: number): TrackFrame {
  const point = path.pointAt(s, new THREE.Vector3());
  const ahead = path.pointAt(s + 0.5, new THREE.Vector3());
  const tangent = ahead.sub(point).setY(0).normalize();
  const side = new THREE.Vector3(-tangent.z, 0, tangent.x);
  return { point, tangent, side };
}

function buildBermGeometry(path: TrackPath, span: TunnelSpan): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= LENGTH_STEPS; i++) {
    const u = i / LENGTH_STEPS;
    // The berm ends 1 cm inside each portal, so its cut edge hides in the concrete.
    const length = span.end - span.start - 2;
    const { point, side } = sampleTrackFrame(path, span.start + 1 + u * length);
    const distanceFromEnd = Math.min(u, 1 - u) * length;
    // Lumps fade out at both ends so the berm meets the portals on their clean profile.
    const lumpFade = Math.min(1, Math.min(u, 1 - u) * 8);
    for (let j = 0; j <= WIDTH_STEPS; j++) {
      const d = (j / WIDTH_STEPS - 0.5) * 2 * HILL_HALF_WIDTH;
      const x = point.x + side.x * d;
      const z = point.z + side.z * d;
      const base = computeBermProfile(d);
      const lumps = (sampleFractalNoise(x * 0.09 + 7, z * 0.09 + 2, 3, 19) - 0.5) * 5 * lumpFade * (base / HILL_HEIGHT);
      positions.push(x, Math.max(0.05, shapeHillNearPortal(base + lumps, d, distanceFromEnd)), z);
      uvs.push(x * 0.06, z * 0.06);
    }
  }
  const row = WIDTH_STEPS + 1;
  for (let i = 0; i < LENGTH_STEPS; i++) {
    for (let j = 0; j < WIDTH_STEPS; j++) {
      const a = i * row + j;
      indices.push(a, a + 1, a + row, a + 1, a + row + 1, a + row);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  // Winding depends on the side vector's handedness: make sure normals point up.
  const normal = geometry.getAttribute('normal');
  if (normal.getY(Math.floor(normal.count / 2)) < 0) {
    geometry.index!.array.reverse();
    geometry.computeVertexNormals();
  }
  return geometry;
}

/** Concrete headwall with a crowned top and an arched opening. */
function buildPortalGeometry(): THREE.ExtrudeGeometry {
  const outline = new THREE.Shape();
  const crown = 1.2;
  outline.moveTo(-PORTAL_HALF_WIDTH, 0);
  outline.lineTo(-PORTAL_HALF_WIDTH, PORTAL_TOP - crown);
  outline.quadraticCurveTo(0, PORTAL_TOP + crown, PORTAL_HALF_WIDTH, PORTAL_TOP - crown);
  outline.lineTo(PORTAL_HALF_WIDTH, 0);
  outline.lineTo(-PORTAL_HALF_WIDTH, 0);

  const radius = ARCH_WIDTH / 2;
  const springLine = ARCH_HEIGHT - radius;
  const arch = new THREE.Path();
  arch.moveTo(-radius, 0);
  arch.lineTo(-radius, springLine);
  arch.absarc(0, springLine, radius, Math.PI, 0, true);
  arch.lineTo(radius, 0);
  arch.lineTo(-radius, 0);
  outline.holes.push(arch);

  return new THREE.ExtrudeGeometry(outline, {
    depth: PORTAL_DEPTH, bevelEnabled: true, bevelThickness: 0.25, bevelSize: 0.25, bevelSegments: 1, curveSegments: 16,
  });
}

/**
 * The tunnel's inside: the portal's own arch, straight jambs and a floor, swept along the track.
 * It darkens away from each mouth, so the opening reads as deep without showing the hill's underside.
 */
function buildLiningGeometry(path: TrackPath, span: TunnelSpan): THREE.BufferGeometry {
  const radius = ARCH_WIDTH / 2 + 0.15; // hidden behind the portal's edge
  const springLine = ARCH_HEIGHT - ARCH_WIDTH / 2;
  const profile: Array<readonly [number, number]> = [[-radius, LINING_FLOOR]];
  for (let i = 0; i <= 10; i++) {
    const angle = Math.PI * (1 - i / 10);
    profile.push([Math.cos(angle) * radius, springLine + Math.sin(angle) * radius]);
  }
  profile.push([radius, LINING_FLOOR], [-radius, LINING_FLOOR]);

  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const mouth = new THREE.Color('#8f9097'), deep = new THREE.Color('#0d0c0c'), color = new THREE.Color();
  const steps = 60;
  const length = span.end - span.start - PORTAL_DEPTH;
  for (let i = 0; i <= steps; i++) {
    const s = (i / steps) * length;
    const { point, side } = sampleTrackFrame(path, span.start + PORTAL_DEPTH / 2 + s);
    color.lerpColors(deep, mouth, Math.exp(-Math.min(s, length - s) / LINING_DARKENING));
    for (const [d, y] of profile) {
      positions.push(point.x + side.x * d, y, point.z + side.z * d);
      colors.push(color.r, color.g, color.b);
    }
  }
  for (let i = 0; i < steps; i++) {
    for (let j = 0; j < profile.length - 1; j++) {
      const a = i * profile.length + j, b = a + profile.length;
      indices.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** Cast-concrete look: grey, rough, with faint form-board lines baked into a small texture. */
function createConcreteMaterial(): THREE.MeshStandardMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const context = canvas.getContext('2d');
  if (context) {
    context.fillStyle = '#8a8a87';
    context.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 128; y++) {
      for (let x = 0; x < 128; x += 2) {
        const shade = sampleFractalNoise(x / 9, y / 9, 3, 31) - 0.5;
        context.fillStyle = `rgba(${shade > 0 ? '255,255,255' : '0,0,0'},${Math.abs(shade) * 0.25})`;
        context.fillRect(x, y, 2, 1);
      }
    }
    context.fillStyle = 'rgba(0,0,0,0.18)';
    for (let y = 0; y < 128; y += 32) context.fillRect(0, y, 128, 1); // form-board seams
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(0.12, 0.12); // extrude UVs are in cm
  return new THREE.MeshStandardMaterial({ color: '#ffffff', map, roughness: 0.95 });
}

export function buildTrainTunnelHill(path: TrackPath, span: TunnelSpan): THREE.Group {
  const group = new THREE.Group();
  group.name = 'train-tunnel-hill';

  const hill = new THREE.Mesh(buildBermGeometry(path, span), createFoamSnowMaterial(false));
  hill.name = 'tunnel_hill';
  hill.castShadow = true;
  hill.receiveShadow = true;
  group.add(hill);

  const lining = new THREE.Mesh(
    buildLiningGeometry(path, span),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide }),
  );
  lining.name = 'tunnel_lining';
  group.add(lining);

  const portalGeometry = buildPortalGeometry();
  const concrete = createConcreteMaterial();
  for (const [s, facing] of [[span.start, -1], [span.end, 1]] as const) {
    const { point, tangent } = sampleTrackFrame(path, s);
    const portal = new THREE.Mesh(portalGeometry, concrete);
    portal.name = 'tunnel_portal';
    // Extrusion runs along +z: aim +z into the hill, so the front face (z = 0) is the entrance.
    portal.position.copy(point).setY(0);
    portal.lookAt(point.clone().addScaledVector(tangent, -facing).setY(0));
    portal.castShadow = true;
    portal.receiveShadow = true;
    group.add(portal);
  }
  return group;
}
