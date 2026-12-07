import type * as THREE from 'three';
import type { PartKit } from './parts';
import type { Rng } from './rng';

export type ParamValue = number | boolean | string;
export type ParamRecord = Record<string, ParamValue>;

export type ParamSpec<P extends ParamRecord> =
  | { key: keyof P & string; label: string; kind: 'number'; min: number; max: number; step: number }
  | { key: keyof P & string; label: string; kind: 'color' }
  | { key: keyof P & string; label: string; kind: 'boolean' }
  | { key: keyof P & string; label: string; kind: 'select'; options: readonly string[] };

export interface AssetBuildContext<P extends ParamRecord> {
  params: P;
  rng: Rng;
  kit: PartKit;
  /** true in the full scene, where assets skip their own light sources to save fill rate. */
  inGallery: boolean;
}

export interface BuiltAsset {
  /** Called every frame with seconds since start and the frame delta. */
  animate?: (time: number, delta: number) => void;
}

export interface AssetDefinition<P extends ParamRecord = ParamRecord> {
  id: string;
  label: string;
  /** One line on scale, shown in the HUD. */
  scaleNote: string;
  defaults: P;
  params: ParamSpec<P>[];
  build(ctx: AssetBuildContext<P>): BuiltAsset;
}

export function defineAsset<P extends ParamRecord>(definition: AssetDefinition<P>): AssetDefinition<ParamRecord> {
  return definition as unknown as AssetDefinition<ParamRecord>;
}

export type Vec3Tuple = readonly [number, number, number];
export type { THREE };
