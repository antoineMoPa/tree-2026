import * as THREE from "three";
import { sampleSmoothNoise, type BurnState } from "../sim/burn-state";
import { HEARTH } from "../scene/fireplace-layout";

const FIRE_COLOR = new THREE.Color().setRGB(1.0, 0.46, 0.16, THREE.SRGBColorSpace);

/**
 * Virtual point lights that only the fireplace's own materials see. Every real light in the
 * tree scene is shaded on every needle, and three fire lights doubled the frame time.
 */
interface FirelightSet {
  /** Fireplace-local positions. */
  local: THREE.Vector3[];
  /** World positions, uploaded to the shaders. */
  world: THREE.Vector3[];
  /** Color × intensity in candela, as three's punctual lights use it. */
  radiance: THREE.Color[];
  baseIntensity: number[];
  baseColor: THREE.Color[];
}

function createFirelightSet(lights: { position: THREE.Vector3; intensity: number; color: THREE.Color }[]): FirelightSet {
  return {
    local: lights.map(light => light.position),
    world: lights.map(light => light.position.clone()),
    radiance: lights.map(light => light.color.clone().multiplyScalar(light.intensity)),
    baseIntensity: lights.map(light => light.intensity),
    baseColor: lights.map(light => light.color.clone()),
  };
}

/** Adds the set's lights to a material's direct lighting, through three's own BRDF. */
function addFirelightToMaterial(material: THREE.MeshStandardMaterial, set: FirelightSet, name: string): void {
  const count = set.world.length;
  const previousCompile = material.onBeforeCompile.bind(material);
  const previousKey = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    previousCompile(shader, renderer);
    shader.uniforms.uFirelightWorld = { value: set.world };
    shader.uniforms.uFirelightRadiance = { value: set.radiance };
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform vec3 uFirelightWorld[${count}];\nuniform vec3 uFirelightRadiance[${count}];`)
      .replace(
        "#include <lights_fragment_begin>",
        `#include <lights_fragment_begin>
        for (int i = 0; i < ${count}; i++) {
          vec3 toFirelight = (viewMatrix * vec4(uFirelightWorld[i], 1.0)).xyz - geometryPosition;
          float firelightDistance = length(toFirelight);
          IncidentLight firelight;
          firelight.direction = toFirelight / firelightDistance;
          firelight.color = uFirelightRadiance[i] * getDistanceAttenuation(firelightDistance, 0.0, 2.0);
          firelight.visible = true;
          RE_Direct(firelight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
        }`,
      );
  };
  material.customProgramCacheKey = () => `${previousKey()}-firelight-${name}-${count}`;
}

/** Warm light pooled on the floor in front of the hearth: one additive decal, no scene light. */
function buildFloorGlow(): THREE.Mesh {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("2D canvas unavailable");
  const gradient = context.createRadialGradient(size / 2, 0, 0, size / 2, 0, size);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.35, "rgba(255,255,255,0.45)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  const material = new THREE.MeshBasicMaterial({
    map: texture,
    color: FIRE_COLOR,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: true,
  });
  const width = 2.6, depth = 1.6;
  const geometry = new THREE.PlaneGeometry(width, depth);
  geometry.rotateX(-Math.PI / 2);
  const glow = new THREE.Mesh(geometry, material);
  // The gradient's bright edge sits against the hearth's front.
  glow.position.set(0, 0.003, HEARTH.front + depth / 2);
  glow.renderOrder = 2;
  glow.name = "fireplace-floor-glow";
  return glow;
}

/**
 * Firelight for the tree scene. Interior lights sit among the logs and light the firebox;
 * the spill light sits just behind the glass and lights what is in front of it (hearth,
 * insert frame, handles). The room gets a floor glow instead of a real light.
 */
export class FireLights {
  readonly group = new THREE.Group();
  private readonly interior = createFirelightSet([
    { position: new THREE.Vector3(0, 0.8, -0.2), intensity: 1.0, color: FIRE_COLOR },
    { position: new THREE.Vector3(0, 0.64, -0.04), intensity: 0.22, color: FIRE_COLOR.clone().offsetHSL(-0.01, 0, -0.05) },
  ]);
  private readonly spill = createFirelightSet([{ position: new THREE.Vector3(0, 0.6, -0.06), intensity: 0.9, color: FIRE_COLOR }]);
  private readonly floorGlow = buildFloorGlow();
  private readonly floorGlowOpacity = 0.16;

  constructor() {
    this.group.add(this.floorGlow);
  }

  /** Firebox plates, logs and coals. */
  lightInteriorMaterials(materials: THREE.MeshStandardMaterial[]): void {
    for (const material of materials) addFirelightToMaterial(material, this.interior, "interior");
  }

  /** Hearth, insert, handles and glass: lit from behind the doors. */
  lightExteriorMaterials(materials: THREE.MeshStandardMaterial[]): void {
    for (const material of materials) addFirelightToMaterial(material, this.spill, "spill");
  }

  /** Brightness breathes with the burn state, plus fast flicker from the flames. */
  flickerWithFire(time: number, burn: BurnState, fireplaceMatrix: THREE.Matrix4): void {
    const fast = sampleSmoothNoise(time * 9.0) * 0.6 + sampleSmoothNoise(time * 17.0 + 4.0) * 0.4;
    const slow = sampleSmoothNoise(time * 1.3 + 2.0);
    const output = burn.heat * (0.72 + 0.18 * slow + 0.22 * fast);
    const embersOutput = 0.6 * burn.embers + 0.4 * output;
    this.updateSet(this.interior, [output, embersOutput], fireplaceMatrix);
    this.updateSet(this.spill, [output], fireplaceMatrix);
    (this.floorGlow.material as THREE.MeshBasicMaterial).opacity = this.floorGlowOpacity * output;
  }

  private updateSet(set: FirelightSet, outputs: number[], fireplaceMatrix: THREE.Matrix4): void {
    set.local.forEach((local, i) => {
      set.world[i]!.copy(local).applyMatrix4(fireplaceMatrix);
      set.radiance[i]!.copy(set.baseColor[i] ?? FIRE_COLOR).multiplyScalar((set.baseIntensity[i] ?? 0) * (outputs[i] ?? 1));
    });
  }
}
