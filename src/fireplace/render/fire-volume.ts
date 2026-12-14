import * as THREE from "three";
import { VALUE_NOISE } from "../glsl/noise";
import { SIM_EXTENT } from "../scene/fireplace-layout";

/** One layer through the middle of the firebox carries both the flames and the smoke. */
const LAYER_Z = -0.21;

const LAYER_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

/**
 * Emission + absorption in one premultiplied pass (blend One, OneMinusSrcAlpha):
 * - flame glow comes from the burn-rate field, colored by Planck at the gas temperature,
 * - smoke absorbs with a warm absorption tint and scatters firelight from below,
 * - glow is masked by smoke in front of it, so it peeks through thin areas,
 * - fast, fine detail only at flame edges; the body stays coherent.
 */
const LAYER_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D uScalars;
uniform float uTime;
uniform float uExposure;
uniform float uFireGlow;
${VALUE_NOISE}

vec3 measureBlackbody(float kelvin) {
  vec3 wavelength = vec3(610e-9, 550e-9, 465e-9);
  vec3 radiance = 1.0 / (pow(wavelength / 550e-9, vec3(5.0)) * (exp(1.4388e-2 / (wavelength * kelvin)) - 1.0));
  return radiance / max(radiance.r, 1e-12);
}

vec2 warpLookup(vec2 uv) {
  float rise = uTime * 1.3;
  vec2 warp = vec2(
    fbm(vec2(uv.x * 9.0, uv.y * 4.5 - rise)) - 0.5,
    fbm(vec2(uv.x * 6.0 + 3.1, uv.y * 7.0 - rise * 1.4)) - 0.5);
  return uv + warp * vec2(0.012, 0.018) * smoothstep(0.03, 0.22, uv.y);
}

// Firelight reaching a point: hot gas just below and around it.
float gatherFirelight(vec2 uv) {
  float light = 0.0;
  light += texture2D(uScalars, uv + vec2(0.0, -0.04)).r;
  light += texture2D(uScalars, uv + vec2(-0.05, -0.09)).r;
  light += texture2D(uScalars, uv + vec2(0.05, -0.09)).r;
  light += texture2D(uScalars, uv + vec2(0.0, -0.16)).r;
  return light * 0.25;
}

void main() {
  vec2 uv = warpLookup(vUv);
  vec4 s = texture2D(uScalars, uv);
  // Soft body: a small blur of the temperature, so flames have volume instead of tube edges.
  float blurred = 0.0;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.785398;
    blurred += texture2D(uScalars, uv + vec2(cos(a), sin(a)) * vec2(0.015, 0.009)).r;
  }
  float body = mix(s.r, blurred * 0.125, 0.6);
  float side = smoothstep(0.0, 0.05, uv.x) * smoothstep(0.0, 0.05, 1.0 - uv.x);

  // Flame: where gas burns now, or is still close to burning temperature.
  float reaction = 1.0 - exp(-s.a * 0.12);
  // Ragged tips: noise shifts the glow threshold, most where the gas is cooling,
  // so tongues tear off and flicker fast while the hot core stays whole.
  float tear = fbm(vec2(uv.x * 34.0, uv.y * 16.0 - uTime * 7.0)) * 0.65
             + fbm(vec2(uv.x * 60.0, uv.y * 26.0 - uTime * 11.0)) * 0.35;
  float erosion = (tear - 0.5) * 0.34 * (1.0 - smoothstep(0.75, 1.4, body));
  float flame = max(reaction * 0.45, smoothstep(0.42 + erosion, 0.82 + erosion, body));
  // Core white-yellow, edges orange, thin tips dull red.
  float kelvin = clamp(950.0 + 1150.0 * flame * smoothstep(0.3, 1.2, body), 950.0, 2250.0);
  float brightness = pow(flame, 1.7) * (0.25 + 0.75 * smoothstep(0.4, 1.3, body));
  // Streaks along the rising flow: thin bright and dim filaments inside the body.
  float streaks = fbm(vec2(uv.x * 70.0, uv.y * 9.0 - uTime * 4.5));
  brightness *= 0.78 + 0.44 * streaks;
  vec3 emission = measureBlackbody(kelvin) * brightness * uExposure;
  // Thin blue base where gas burns before it is hot enough to glow.
  emission += vec3(0.03, 0.08, 0.45) * pow(reaction, 2.0) * (1.0 - smoothstep(0.3, 0.55, s.r)) * uExposure * 0.12;

  // Smoke: absorption with a warm tint, lit by the fire below it.
  float wisps = 0.6 + 0.8 * fbm(vec2(uv.x * 12.0, uv.y * 7.0 - uTime * 0.7));
  // Soot inside the flame glows; it only darkens and absorbs once it has cooled.
  float smoke = s.g * wisps * (1.0 - smoothstep(0.1, 0.4, body)) * (1.0 - smoothstep(0.15, 0.6, gatherFirelight(uv)));
  float smokeAlpha = 1.0 - exp(-smoke * 3.0);
  vec3 absorption = vec3(0.425, 0.36, 0.3);
  vec3 inscatter = absorption * vec3(1.0, 0.55, 0.28) * (0.08 * uFireGlow + 0.9 * gatherFirelight(uv));
  emission *= exp(-smoke * 1.5);

  // Luminous soot makes the flame body slightly opaque, so it reads as a solid, not a glow.
  float alpha = clamp(max(smokeAlpha * 0.6, pow(flame, 3.0) * 0.35), 0.0, 0.92) * side;
  vec3 color = (emission + inscatter * smokeAlpha) * side;
  // Capped low: the scene blooms everything above 1, and hot flame cores would flood the bloom.
  gl_FragColor = vec4(min(color, vec3(3.0)), alpha);
}
`;

export class FireVolume {
  readonly group = new THREE.Group();
  private readonly time: THREE.IUniform<number> = { value: 0 };
  private readonly exposure: THREE.IUniform<number> = { value: 1 };
  private readonly scalars: THREE.IUniform<THREE.Texture | null> = { value: null };
  private readonly fireGlow: THREE.IUniform<number> = { value: 1 };

  constructor() {
    const material = new THREE.ShaderMaterial({
      vertexShader: LAYER_VERTEX,
      fragmentShader: LAYER_FRAGMENT,
      uniforms: { uScalars: this.scalars, uTime: this.time, uExposure: this.exposure, uFireGlow: this.fireGlow },
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    const layer = new THREE.Mesh(new THREE.PlaneGeometry(SIM_EXTENT.width, SIM_EXTENT.height), material);
    layer.position.set(0, SIM_EXTENT.floorY + SIM_EXTENT.height / 2, LAYER_Z);
    layer.renderOrder = 10;
    layer.frustumCulled = false;
    this.group.add(layer);
  }

  showFireFrame(scalars: THREE.Texture, time: number, exposure: number, fireGlow: number): void {
    this.scalars.value = scalars;
    this.time.value = time;
    this.exposure.value = exposure;
    this.fireGlow.value = fireGlow;
  }
}
