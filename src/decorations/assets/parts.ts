// PartKit: every asset registers its meshes here, so the baker and the view modes can
// swap each mesh between its low game geometry and its high source geometry.
import * as THREE from 'three';
import type { ShapeFactory } from './geometry';
import type { BrickStyle } from './surface';

export type ViewMode = 'low' | 'baked' | 'high';

export interface BakePart {
  mesh: THREE.Mesh;
  factory: ShapeFactory;
  low: THREE.BufferGeometry;
  high: THREE.BufferGeometry | null;
  baseMaterial: THREE.Material;
  /** Baked procedural brick: albedo, roughness and micro normals. */
  brick: BrickStyle | null;
  /** Texel density multiplier in the atlas (hero surfaces get more). */
  texelWeight: number;
}

export interface PartPlacement {
  name?: string;
  position?: readonly [number, number, number];
  rotation?: readonly [number, number, number];
  scale?: number | readonly [number, number, number];
  castShadow?: boolean;
  receiveShadow?: boolean;
  brick?: BrickStyle;
  texelWeight?: number;
}

export class PartKit {
  readonly parts: BakePart[] = [];
  readonly root = new THREE.Group();
  private readonly bakedMaterials = new Map<string, THREE.Material>();
  private atlas: THREE.Texture | null = null;
  private albedoAtlas: THREE.Texture | null = null;
  private roughnessAtlas: THREE.Texture | null = null;

  addPart(parent: THREE.Object3D, factory: ShapeFactory, material: THREE.Material, placement: PartPlacement = {}): THREE.Mesh {
    const low = factory.build('low');
    const mesh = new THREE.Mesh(low, material);
    mesh.name = placement.name ?? '';
    if (placement.position) mesh.position.set(...placement.position);
    if (placement.rotation) mesh.rotation.set(...placement.rotation);
    if (typeof placement.scale === 'number') mesh.scale.setScalar(placement.scale);
    else if (placement.scale) mesh.scale.set(...placement.scale);
    mesh.castShadow = placement.castShadow ?? true;
    mesh.receiveShadow = placement.receiveShadow ?? true;
    parent.add(mesh);
    this.parts.push({ mesh, factory, low, high: null, baseMaterial: material, brick: placement.brick ?? null, texelWeight: placement.texelWeight ?? 1 });
    return mesh;
  }

  listBakeableParts(): BakePart[] {
    return this.parts.filter((p) => p.factory.bakeable);
  }

  ensureHighGeometry(part: BakePart): THREE.BufferGeometry {
    if (!part.high) part.high = part.factory.bakeable ? part.factory.build('high') : part.low;
    return part.high;
  }

  setAtlases(normal: THREE.Texture | null, albedo: THREE.Texture | null = null, roughness: THREE.Texture | null = null): void {
    this.atlas = normal;
    this.albedoAtlas = albedo;
    this.roughnessAtlas = roughness;
    for (const m of this.bakedMaterials.values()) m.dispose();
    this.bakedMaterials.clear();
  }

  hasNormalAtlas(): boolean {
    return this.atlas !== null;
  }

  applyViewMode(mode: ViewMode): void {
    for (const part of this.parts) {
      if (!part.factory.bakeable) continue;
      part.mesh.geometry = mode === 'high' ? this.ensureHighGeometry(part) : part.low;
      part.mesh.material = mode === 'baked' && this.atlas ? this.getBakedMaterial(part.baseMaterial, part.brick !== null) : part.baseMaterial;
    }
  }

  private getBakedMaterial(base: THREE.Material, surfaced: boolean): THREE.Material {
    const key = `${base.uuid}:${surfaced}`;
    const cached = this.bakedMaterials.get(key);
    if (cached) return cached;
    if (!(base instanceof THREE.MeshStandardMaterial)) return base;
    const baked = base.clone();
    baked.normalMap = this.atlas;
    baked.normalScale.set(1, 1);
    if (surfaced && this.albedoAtlas) {
      baked.map = this.albedoAtlas;
      baked.color.set('#ffffff');
      baked.roughnessMap = this.roughnessAtlas;
      baked.roughness = 1;
    }
    // Keep animated emissive/opacity in sync with the material the asset animates.
    baked.onBeforeRender = () => {
      baked.emissiveIntensity = base.emissiveIntensity;
      baked.opacity = base.opacity;
      baked.emissive.copy(base.emissive);
    };
    this.bakedMaterials.set(key, baked);
    return baked;
  }

  disposeAll(): void {
    const disposed = new Set<unknown>();
    this.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) if (!disposed.has(m)) { disposed.add(m); m.dispose(); }
    });
    for (const p of this.parts) {
      p.low.dispose();
      p.high?.dispose();
      if (!disposed.has(p.baseMaterial)) p.baseMaterial.dispose();
    }
    this.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && !disposed.has(mesh.geometry)) { disposed.add(mesh.geometry); mesh.geometry.dispose(); }
    });
    for (const m of this.bakedMaterials.values()) m.dispose();
    this.atlas?.dispose();
    this.albedoAtlas?.dispose();
    this.roughnessAtlas?.dispose();
  }
}
