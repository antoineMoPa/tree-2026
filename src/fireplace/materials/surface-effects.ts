import * as THREE from "three";
import { VALUE_NOISE } from "../glsl/noise";

export type SootPattern = "firebox" | "plume";

export interface SootSettings {
  pattern: SootPattern;
  /** Opening edges in world meters, for the plume above the lintel. */
  openingLeft: number;
  openingRight: number;
  openingTop: number;
  fireboxFloor: number;
}

const SOOT_FUNCTIONS = /* glsl */ `
${VALUE_NOISE}
varying vec3 vSootWorld;
uniform vec4 uSootOpening; // left, right, top, firebox floor
uniform int uSootPattern;
float measureSoot(vec3 p) {
  float blotch = fbm(p.xy * 9.0 + p.z * 5.0);
  if (uSootPattern == 0) {
    float rise = smoothstep(uSootOpening.w, uSootOpening.z, p.y);
    return clamp(0.9 + 0.08 * rise + 0.12 * (blotch - 0.5), 0.0, 0.99);
  }
  if (p.z < -0.004) return 0.0;
  float centerX = 0.5 * (uSootOpening.x + uSootOpening.y);
  float halfWidth = 0.5 * (uSootOpening.y - uSootOpening.x);
  float above = p.y - uSootOpening.z;
  if (above < 0.0) return 0.0;
  float spread = halfWidth * (0.7 + 1.1 * above);
  float across = (p.x - centerX) / spread;
  float plume = exp(-across * across * 1.8) * exp(-above * 2.4);
  float streaks = fbm(vec2(p.x * 14.0, p.y * 3.0));
  return clamp(plume * (0.75 + 0.7 * streaks), 0.0, 0.92);
}
`;

/** Darkens brick with soot: inside the firebox, and as a plume above the lintel. */
export function applySootStain(material: THREE.MeshStandardMaterial, settings: SootSettings): void {
  material.onBeforeCompile = shader => {
    shader.uniforms.uSootOpening = { value: new THREE.Vector4(settings.openingLeft, settings.openingRight, settings.openingTop, settings.fireboxFloor) };
    shader.uniforms.uSootPattern = { value: settings.pattern === "firebox" ? 0 : 1 };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vSootWorld;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSootWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${SOOT_FUNCTIONS}`)
      .replace("#include <map_fragment>", "#include <map_fragment>\nfloat soot = measureSoot(vSootWorld);\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.011, 0.010, 0.009), soot);")
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 1.0, soot * 0.6);");
  };
  material.customProgramCacheKey = () => `soot-${settings.pattern}`;
}

/** Makes emissive embers breathe: slow drifting hot spots on top of the baked glow. */
export function applyEmberShimmer(material: THREE.MeshStandardMaterial, time: THREE.IUniform<number>, seed: number, glowFacesDown: boolean): void {
  material.onBeforeCompile = shader => {
    shader.uniforms.uEmberTime = time;
    shader.uniforms.uEmberSeed = { value: seed };
    shader.uniforms.uEmberUnderside = { value: glowFacesDown ? 0.85 : 0 };
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${VALUE_NOISE}\nuniform float uEmberTime;\nuniform float uEmberSeed;\nuniform float uEmberUnderside;`)
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        vec2 emberUv = vEmissiveMapUv * vec2(6.0, 9.0) + uEmberSeed;
        float breathe = valueNoise(emberUv + vec2(uEmberTime * 0.35, -uEmberTime * 0.22));
        float flutter = valueNoise(emberUv * 3.1 - vec2(uEmberTime * 1.7, uEmberTime * 0.9));
        float worldUp = inverseTransformDirection(normal, viewMatrix).y;
        float underside = mix(1.0, smoothstep(0.5, -0.5, worldUp), uEmberUnderside);
        totalEmissiveRadiance *= (0.25 + 1.5 * breathe * breathe + 0.45 * flutter) * underside;`,
      );
  };
  material.customProgramCacheKey = () => `ember-shimmer-${glowFacesDown}`;
}
