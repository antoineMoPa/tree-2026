import * as THREE from "three";
import { FullscreenPass, createShaderPassMaterial } from "./gpu-pass";

export type BakedMapKind = "albedo" | "normal" | "orm" | "emissive";

const OUTPUT_INDEX: Record<BakedMapKind, number> = { albedo: 0, normal: 1, orm: 2, emissive: 3 };

export interface BakedMap {
  texture: THREE.Texture;
  /** RGBA bytes, bottom row first, kept for the debug views. Empty when the bake skipped the readback. */
  pixels: Uint8Array;
  size: number;
}

export type BakedMapSet = Partial<Record<BakedMapKind, BakedMap>>;

const pass = new FullscreenPass();

/**
 * Renders a procedural material shader once per requested map into tiling,
 * mipmapped textures. The shader picks its output from the `uOutput` uniform.
 */
export function bakeMaterialMaps(
  renderer: THREE.WebGLRenderer,
  fragmentShader: string,
  uniforms: Record<string, THREE.IUniform>,
  kinds: readonly BakedMapKind[],
  size: number,
  /** Reading pixels back stalls the GPU: skip it when no debug view needs them. */
  readPixels = true,
): BakedMapSet {
  const outputUniform: THREE.IUniform<number> = { value: 0 };
  const texelUniform: THREE.IUniform<THREE.Vector2> = { value: new THREE.Vector2(1 / size, 1 / size) };
  const material = createShaderPassMaterial(fragmentShader, { ...uniforms, uOutput: outputUniform, uTexel: texelUniform });
  const maps: BakedMapSet = {};
  for (const kind of kinds) {
    const target = new THREE.WebGLRenderTarget(size, size, {
      type: THREE.UnsignedByteType,
      format: THREE.RGBAFormat,
      colorSpace: kind === "albedo" || kind === "emissive" ? THREE.SRGBColorSpace : THREE.NoColorSpace,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
      generateMipmaps: true,
      depthBuffer: false,
      anisotropy: renderer.capabilities.getMaxAnisotropy(),
    });
    outputUniform.value = OUTPUT_INDEX[kind];
    pass.renderMaterialToTarget(renderer, material, target);
    const pixels = new Uint8Array(readPixels ? size * size * 4 : 0);
    if (readPixels) renderer.readRenderTargetPixels(target, 0, 0, size, size, pixels);
    maps[kind] = { texture: target.texture, pixels, size };
  }
  material.dispose();
  return maps;
}

export function requireBakedMap(maps: BakedMapSet, kind: BakedMapKind): BakedMap {
  const map = maps[kind];
  if (!map) throw new Error(`Missing baked ${kind} map.`);
  return map;
}
