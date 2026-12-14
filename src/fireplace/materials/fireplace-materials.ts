import * as THREE from "three";
import { requireBakedMap, type BakedMapSet } from "../core/texture-baker";
import { COVER, FIREBOX_FLOOR_Y, OPENING } from "../scene/fireplace-layout";
import type { CasingMaterials } from "../scene/casing";
import type { FuelBedMaterials } from "../scene/fuel-bed";
import { bakeBrickMaps } from "./brick-maps";
import { METAL_STUDY_PRESETS, bakeMetalMaps } from "./metal-maps";
import { applyEmberShimmer, applySootStain } from "./surface-effects";
import { bakeHonedStoneMaps } from "./stone-maps";
import { bakeCharredBarkMaps, bakeEmberBedMaps } from "./wood-maps";

export interface FireplaceMaterials {
  casing: CasingMaterials;
  fuel: FuelBedMaterials;
  /** Emissive maps scaled each frame by the fire output. */
  glowing: { material: THREE.MeshStandardMaterial; base: number }[];
  emberTime: THREE.IUniform<number>;
  bakes: { brick: BakedMapSet; stone: BakedMapSet; blackMetal: BakedMapSet; gold: BakedMapSet; bark: BakedMapSet; embers: BakedMapSet };
}

function createBrickMaterial(maps: BakedMapSet): THREE.MeshStandardMaterial {
  const orm = requireBakedMap(maps, "orm").texture;
  return new THREE.MeshStandardMaterial({
    map: requireBakedMap(maps, "albedo").texture,
    normalMap: requireBakedMap(maps, "normal").texture,
    normalScale: new THREE.Vector2(1.6, 1.6),
    roughnessMap: orm,
    aoMap: orm,
    aoMapIntensity: 1,
    roughness: 1,
    metalness: 0,
  });
}

function createMetalMaterial(maps: BakedMapSet, color: THREE.Color, metalness: number, normalScale: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    metalness,
    roughness: 1,
    roughnessMap: requireBakedMap(maps, "orm").texture,
    normalMap: requireBakedMap(maps, "normal").texture,
    normalScale: new THREE.Vector2(normalScale, normalScale),
  });
}

export function createFireplaceMaterials(renderer: THREE.WebGLRenderer): FireplaceMaterials {
  const bakes = {
    brick: bakeBrickMaps(renderer),
    stone: bakeHonedStoneMaps(renderer),
    blackMetal: bakeMetalMaps(renderer, "blackMetal"),
    gold: bakeMetalMaps(renderer, "gold"),
    bark: bakeCharredBarkMaps(renderer),
    embers: bakeEmberBedMaps(renderer),
  };
  const brick = createBrickMaterial(bakes.brick);
  const mortar = new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(0.42, 0.39, 0.35), roughness: 0.97 });
  const stone = new THREE.MeshStandardMaterial({
    map: requireBakedMap(bakes.stone, "albedo").texture,
    normalMap: requireBakedMap(bakes.stone, "normal").texture,
    roughnessMap: requireBakedMap(bakes.stone, "orm").texture,
    roughness: 1,
    metalness: 0,
  });
  // Smoke rising out of the doors leaves a stain on the cover above the opening.
  applySootStain(stone, { pattern: "plume", openingLeft: OPENING.left, openingRight: OPENING.right, openingTop: COVER.bottom, fireboxFloor: FIREBOX_FLOOR_Y });

  // Blackened steel: the study's steel F0, darkened to a stove finish.
  const blackMetal = createMetalMaterial(bakes.blackMetal, new THREE.Color().setRGB(0.045, 0.045, 0.048), 0.85, 1.0);
  const goldF0 = METAL_STUDY_PRESETS.gold.f0;
  // Smoked cast iron: near-black, rougher than the insert, with a faint sheen.
  const smokedIron = createMetalMaterial(bakes.blackMetal, new THREE.Color().setRGB(0.022, 0.02, 0.019), 0.55, 0.45);
  const gold = createMetalMaterial(bakes.gold, new THREE.Color().setRGB(goldF0[0], goldF0[1], goldF0[2]), 1, 0.6);
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x0a0806,
    metalness: 0,
    roughness: 0.16,
    transparent: true,
    opacity: 0.1,
    depthWrite: false,
    specularIntensity: 1,
  });

  const emberTime: THREE.IUniform<number> = { value: 0 };
  const bark = [0, 1, 2].map(index => {
    const material = new THREE.MeshStandardMaterial({
      map: requireBakedMap(bakes.bark, "albedo").texture,
      // Firelight is strong and close; charred wood reflects little of it.
      color: new THREE.Color().setRGB(0.5, 0.46, 0.43),
      normalMap: requireBakedMap(bakes.bark, "normal").texture,
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughnessMap: requireBakedMap(bakes.bark, "orm").texture,
      aoMap: requireBakedMap(bakes.bark, "orm").texture,
      emissiveMap: requireBakedMap(bakes.bark, "emissive").texture,
      emissive: 0xffffff,
      emissiveIntensity: 1,
      roughness: 1,
      metalness: 0,
    });
    applyEmberShimmer(material, emberTime, index * 3.7, true);
    return material;
  });
  const endGrain = new THREE.MeshStandardMaterial({ color: 0x0c0907, roughness: 0.95, emissive: 0xff4a10, emissiveIntensity: 0.05 });
  const embers = new THREE.MeshStandardMaterial({
    map: requireBakedMap(bakes.embers, "albedo").texture,
    normalMap: requireBakedMap(bakes.embers, "normal").texture,
    roughnessMap: requireBakedMap(bakes.embers, "orm").texture,
    aoMap: requireBakedMap(bakes.embers, "orm").texture,
    emissiveMap: requireBakedMap(bakes.embers, "emissive").texture,
    emissive: 0xffffff,
    emissiveIntensity: 1.2,
    roughness: 1,
    metalness: 0,
  });
  applyEmberShimmer(embers, emberTime, 21.0, false);
  const grate = blackMetal.clone();
  grate.color.setRGB(0.03, 0.028, 0.026);

  return {
    casing: { brick, mortar, stone, smokedIron, blackMetal, gold, glass },
    fuel: { bark, endGrain, embers, grate },
    glowing: [...bark.map(material => ({ material, base: 1 })), { material: embers, base: 4.0 }],
    emberTime,
    bakes,
  };
}
