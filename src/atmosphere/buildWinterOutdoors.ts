import {
  Vector2,
  BackSide, BoxGeometry, BufferAttribute, BufferGeometry, Float32BufferAttribute, Group, MathUtils, Mesh, type MeshPhysicalMaterial, ShaderMaterial, type Texture,
} from 'three';
import { createFoamSnowMaterial } from '../decorations/buildFoamSnowPatch';
import type { RoomLayout } from '../room/buildRoom';
import { sampleFractalNoise } from '../noise';
import { moveToLayer, OUTDOORS_LAYER } from './sceneLayers';
import { PANORAMA_BOUNDS_GLSL, WINTER_SKY_GLSL } from './winterSky';

/**
 * What takes the walls' place: a snowfield past the floor's edge, and a sky dome with the mountains.
 * Both dissolve in over the walls, which the dome reads from a separate render.
 */

const FIELD_RADIUS = 14;
/** Past the floor, the snow melts into the panorama's misty hills over these distances (m), so the horizon has no edge. */
const FIELD_FADE = [0.1, 3.5] as const;
/** Under the wooden floor, the snow lies this low (m); past the floor's edge it drifts up. */
const FIELD_SINK = 0.05;
const RINGS = 40;
const SEGMENTS = 72;

function measureDistancePastFloor(layout: RoomLayout, x: number, z: number): number {
  return Math.max(layout.leftWallX - x, layout.backWallZ - z, x - layout.leftWallX - layout.width, z - layout.backWallZ - layout.depth);
}

function buildSnowfield(layout: RoomLayout): Mesh<BufferGeometry, MeshPhysicalMaterial> {
  const positions: number[] = [0, -FIELD_SINK, 0];
  const colors: number[] = [1, 1, 1, 1];
  const indices: number[] = [];
  for (let ring = 1; ring <= RINGS; ring++) {
    const radius = 0.3 * (FIELD_RADIUS / 0.3) ** ((ring - 1) / (RINGS - 1));
    for (let segment = 0; segment < SEGMENTS; segment++) {
      const angle = (segment / SEGMENTS) * Math.PI * 2;
      const x = Math.cos(angle) * radius, z = Math.sin(angle) * radius;
      const rise = MathUtils.smoothstep(measureDistancePastFloor(layout, x, z), 0.02, 3);
      const drift = sampleFractalNoise(x * 0.5 + 40, z * 0.5 + 40, 3, 23) * 0.3 + 0.02;
      colors.push(1, 1, 1, 1 - MathUtils.smoothstep(measureDistancePastFloor(layout, x, z), ...FIELD_FADE));
      positions.push(x, drift * rise - FIELD_SINK, z);
    }
  }
  for (let segment = 0; segment < SEGMENTS; segment++) {
    const next = (segment + 1) % SEGMENTS;
    indices.push(0, 1 + next, 1 + segment);
    for (let ring = 0; ring < RINGS - 1; ring++) {
      const inner = 1 + ring * SEGMENTS, outer = inner + SEGMENTS;
      indices.push(inner + segment, inner + next, outer + segment, inner + next, outer + next, outer + segment);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  const uv = new Float32Array((positions.length / 3) * 2);
  for (let i = 0; i < uv.length / 2; i++) uv.set([positions[i * 3]! * 6, positions[i * 3 + 2]! * 6], i * 2);
  geometry.setAttribute('uv', new BufferAttribute(uv, 2));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 4));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const material = createFoamSnowMaterial(true);
  material.bumpScale = 1; // the foam's fibers read as water ripples at this size
  material.transparent = true;
  material.depthWrite = false; // the white film follows depth: on faded snow it would draw a hard horizon
  const field = new Mesh(geometry, material);
  field.renderOrder = -5; // before the village's glows
  field.name = 'snowfield';
  field.receiveShadow = true;
  return field;
}

/** Drawn at infinity: it follows the camera, so the mountains never get closer. */
function buildSkyDome(panorama: Texture): Mesh<BoxGeometry, ShaderMaterial> {
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    uniforms: { panorama: { value: panorama }, roomView: { value: null }, viewSize: { value: new Vector2(1, 1) }, dissolve: { value: 1 } },
    vertexShader: /* glsl */ `
varying vec3 vDirection;
void main() {
  vDirection = position;
  gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position.z = gl_Position.w;
}`,
    fragmentShader: /* glsl */ `
varying vec3 vDirection;
uniform sampler2D panorama;
uniform sampler2D roomView;
uniform vec2 viewSize;
uniform float dissolve;
${WINTER_SKY_GLSL}
${PANORAMA_BOUNDS_GLSL}
void main() {
  vec2 angles = measureSkyAngles(normalize(vDirection));
  vec2 uv = (angles - vec2(PANORAMA_AZIMUTH.x, PANORAMA_ELEVATION.x))
    / vec2(PANORAMA_AZIMUTH.y - PANORAMA_AZIMUTH.x, PANORAMA_ELEVATION.y - PANORAMA_ELEVATION.x);
  vec3 painted = texture2D(panorama, vec2(uv.x, clamp(uv.y, 0.001, 0.999))).rgb;
  vec3 sky = mix(painted, paintWinterSky(angles.y), smoothstep(0.82, 0.99, uv.y));
  if (dissolve < 1.0) sky = mix(texture2D(roomView, gl_FragCoord.xy / viewSize).rgb, sky, dissolve);
  gl_FragColor = vec4(sky, 1.0);
}`,
  });
  const dome = new Mesh(new BoxGeometry(2, 2, 2), material);
  dome.name = 'winter-sky';
  dome.frustumCulled = false;
  dome.renderOrder = -10;
  return dome;
}

export interface WinterOutdoors {
  group: Group;
  /** 0: only the walls show (from `roomView`, a render the size of the view). 1: only the outdoors. */
  dissolveFromRoom(amount: number, roomView: Texture, width: number, height: number): void;
}

export function buildWinterOutdoors(panorama: Texture, layout: RoomLayout): WinterOutdoors {
  const outdoors = new Group();
  outdoors.name = 'winter-outdoors';
  const dome = buildSkyDome(panorama);
  const field = buildSnowfield(layout);
  outdoors.add(dome, field);
  moveToLayer(outdoors, OUTDOORS_LAYER);
  return {
    group: outdoors,
    dissolveFromRoom(amount, roomView, width, height) {
      const { uniforms } = dome.material;
      uniforms.dissolve!.value = amount;
      uniforms.roomView!.value = roomView;
      uniforms.viewSize!.value.set(width, height);
      field.material.opacity = amount;
    },
  };
}
