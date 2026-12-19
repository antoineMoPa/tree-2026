import * as THREE from 'three';
import { VALUE_NOISE } from '../fireplace/glsl/noise';

/**
 * Wood smoke over a chimney: one quad that turns to the camera, with a plume of drifting noise.
 * The fireplace's own fluid solver would cost a second simulation for a wisp this small.
 * Units: cm, origin at the flue's mouth.
 */

const PLUME_WIDTH = 9;
const PLUME_HEIGHT = 15;
/** Firelit room at night; by day a grey that shows against both white fog and dark rock. */
const NIGHT_COLOR = new THREE.Color('#3a332e');
const DAY_COLOR = new THREE.Color('#6f7a8a');

export interface ChimneySmoke {
  mesh: THREE.Mesh;
  animate(time: number): void;
  /** Smoke is unlit: follows the scene from night (0) to winter daylight (1). */
  lightSmoke(daylight: number): void;
}

export function buildChimneySmoke(): ChimneySmoke {
  const color = NIGHT_COLOR.clone();
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { time: { value: 0 }, smokeColor: { value: color } },
    vertexShader: /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  // Upright, turned toward the camera around the plume's axis.
  vec3 base = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  float size = length(modelMatrix[1].xyz);
  vec3 toCamera = cameraPosition - base;
  vec3 right = normalize(vec3(toCamera.z, 0.0, -toCamera.x));
  vec3 world = base + size * (right * position.x + vec3(0.0, position.y, 0.0));
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}`,
    fragmentShader: /* glsl */ `
varying vec2 vUv;
uniform float time;
uniform vec3 smokeColor;
${VALUE_NOISE}
void main() {
  // MSAA can sample just past the quad's edge, where pow() of a negative number is NaN and bloom spreads it.
  float rise = clamp(vUv.y, 0.0, 1.0);
  // The wind leans the plume over as it climbs; slow waves travel up it.
  float axis = 0.3 + 0.34 * pow(rise, 1.35) + 0.035 * sin(rise * 9.0 - time * 1.1) * rise;
  float halfWidth = 0.04 + 0.24 * pow(rise, 0.75);
  vec2 flow = vec2((vUv.x - axis) * 5.0, rise * 4.2 - time * 0.42);
  vec2 warp = vec2(fbm(flow * 1.4 + 3.7), fbm(flow * 1.4 + 11.3)) - 0.47;
  float across = (vUv.x - axis + warp.x * 0.3 * rise) / halfWidth;
  float body = exp(-across * across * 1.9);
  float billows = smoothstep(0.2, 0.6, fbm(flow * 2.0 + warp * 2.6));
  float thinning = smoothstep(0.0, 0.03, rise) * pow(1.0 - rise, 0.9);
  float density = body * mix(1.0, 0.3 + 0.7 * billows, smoothstep(0.0, 0.22, rise)) * thinning;
  float edge = smoothstep(0.0, 0.1, vUv.x) * smoothstep(0.0, 0.1, 1.0 - vUv.x);
  // Lit from above: crests lighter than the folds.
  gl_FragColor = vec4(smokeColor * (0.5 + 0.95 * billows), density * edge * 0.92);
}`,
  });
  const geometry = new THREE.PlaneGeometry(PLUME_WIDTH, PLUME_HEIGHT);
  // The plume leaves the quad at 30% of its width: put that point over the flue.
  geometry.translate(PLUME_WIDTH * 0.2, PLUME_HEIGHT / 2, 0);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'chimney-smoke';
  mesh.renderOrder = 3;
  mesh.frustumCulled = false; // the shader moves it away from its own bounds
  return {
    mesh,
    animate(time) {
      material.uniforms.time!.value = time;
    },
    lightSmoke(daylight) {
      color.lerpColors(NIGHT_COLOR, DAY_COLOR, daylight);
    },
  };
}
