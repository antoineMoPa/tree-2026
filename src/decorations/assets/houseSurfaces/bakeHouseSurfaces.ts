import * as THREE from 'three';
import { bakeMaterialMaps, requireBakedMap } from '../../../fireplace/core/texture-baker';
import { buildSurfaceBakeShader, measureSurfaceDomainCm, type HouseSurfaceKind } from './houseSurfaceShaders';
import { WINDOW_ROOM_SHADER } from './windowRoomShader';

/**
 * Bakes the house surfaces once at load, so the houses draw with plain MeshStandardMaterial:
 * albedo, normal and AO/roughness maps that repeat over planar cm UVs (see applyPlanarSurfaceUvs),
 * and vertex colors for the occlusion between parts (see bakeVertexOcclusion).
 */

const BAKE_SIZE = 512;

export interface SurfaceOptions {
  /** Secondary color: mortar for brick and stone. */
  colorB?: THREE.ColorRepresentation;
  seed?: number;
  brickCm?: number;
}

export interface HouseSurfaceLibrary {
  createSurfaceMaterial(kind: HouseSurfaceKind, color: THREE.ColorRepresentation, options?: SurfaceOptions): THREE.MeshStandardMaterial;
  /** A warm lit room with a little tree, curtains and frost: the emissive map of a lit window pane. */
  readWindowRoomTexture(): THREE.Texture;
}

/** The tile size (cm) a surface material repeats over; null for materials without baked maps. */
export function readSurfaceDomain(material: THREE.Material): readonly [number, number] | null {
  return (material.userData.surfaceDomainCm as readonly [number, number] | undefined) ?? null;
}

/** Colors go into the bake as sRGB values, since the albedo target stores sRGB. */
function convertToSrgbUniform(color: THREE.ColorRepresentation): THREE.IUniform<THREE.Color> {
  return { value: new THREE.Color(color).convertLinearToSRGB() };
}

export function createHouseSurfaceLibrary(renderer: THREE.WebGLRenderer): HouseSurfaceLibrary {
  const materials = new Map<string, THREE.MeshStandardMaterial>();
  let windowRoom: THREE.Texture | null = null;
  return {
    createSurfaceMaterial(kind, color, options = {}) {
      const seed = options.seed ?? 0;
      const key = [kind, new THREE.Color(color).getHexString(), options.colorB ? new THREE.Color(options.colorB).getHexString() : '', seed, options.brickCm ?? ''].join('|');
      const cached = materials.get(key);
      if (cached) return cached;
      const domain = measureSurfaceDomainCm(kind, options.brickCm);
      const maps = bakeMaterialMaps(renderer, buildSurfaceBakeShader(kind), {
        uDomain: { value: new THREE.Vector2(...domain) },
        uColorA: convertToSrgbUniform(color),
        uColorB: convertToSrgbUniform(options.colorB ?? color),
        uSeed: { value: seed },
      }, ['albedo', 'normal', 'orm'], BAKE_SIZE, false);
      const orm = requireBakedMap(maps, 'orm').texture;
      const material = new THREE.MeshStandardMaterial({
        map: requireBakedMap(maps, 'albedo').texture,
        normalMap: requireBakedMap(maps, 'normal').texture,
        aoMap: orm,
        aoMapIntensity: 1,
        roughnessMap: orm,
        roughness: 1,
        metalness: 0,
        vertexColors: true,
      });
      material.name = `house-${kind}`;
      material.userData.surfaceDomainCm = domain;
      materials.set(key, material);
      return material;
    },
    readWindowRoomTexture() {
      windowRoom ??= requireBakedMap(bakeMaterialMaps(renderer, WINDOW_ROOM_SHADER, {}, ['albedo'], 256, false), 'albedo').texture;
      return windowRoom;
    },
  };
}
