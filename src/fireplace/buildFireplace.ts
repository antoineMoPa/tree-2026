import * as THREE from "three";
import { createFireplaceMaterials } from "./materials/fireplace-materials";
import { createFirelitEnvironment } from "./render/firelit-environment";
import { FireLights } from "./render/fire-lights";
import { FireVolume } from "./render/fire-volume";
import { buildFirebox, buildHearthAndCover, buildMetalInsert } from "./scene/casing";
import { OPENING, WALL_DEPTH } from "./scene/fireplace-layout";
import { buildFuelBed } from "./scene/fuel-bed";
import { measureBurnState } from "./sim/burn-state";
import { FireSolver } from "./sim/fire-solver";

/** Flame emission scale for the fire layer. */
const FLAME_EXPOSURE = 1.6;
/** Steps the fire runs before the first frame, so it is already burning. */
const WARMUP_STEPS = 180;

export interface Fireplace {
  group: THREE.Group;
  /** Advances the fire simulation and the firelight; call once per frame. */
  animate: (time: number, delta: number) => void;
}

/** What the chimney breast must leave for the fireplace, in fireplace-local meters (x centered). */
export const FIREPLACE_CUTOUT = {
  /** The firebox opening the breast's front face must leave open. */
  opening: OPENING,
  /** The shallowest breast that still holds the firebox. */
  minimumBreastDepth: WALL_DEPTH,
} as const;

export interface FireplacePlacement {
  /** Center of the chimney breast's front face, on the floor (y = 0). */
  frontCenter: THREE.Vector3;
  /** Rotation about y; 0 faces +z. */
  rotationY: number;
}

/**
 * A wood fireplace set into a chimney breast: GPU-simulated flames and smoke, a metal
 * insert with glass doors, a stone hearth and cover, and firelight that spills into the room.
 * The breast itself is the room's to build, around FIREPLACE_CUTOUT.
 */
export function buildFireplace(renderer: THREE.WebGLRenderer, placement: FireplacePlacement): Fireplace {
  const materials = createFireplaceMaterials(renderer);
  // The firebox plates reflect a firelit room, not the scene's environment.
  materials.casing.smokedIron.envMap = createFirelitEnvironment(renderer);
  materials.casing.smokedIron.envMapIntensity = 0.03;

  const group = new THREE.Group();
  group.name = "fireplace";
  group.add(
    buildHearthAndCover(materials.casing),
    buildFirebox(materials.casing),
    buildMetalInsert(materials.casing),
    buildFuelBed(materials.fuel),
  );
  const solver = new FireSolver(renderer);
  const volume = new FireVolume();
  const lights = new FireLights();
  const { casing, fuel } = materials;
  lights.lightInteriorMaterials([casing.smokedIron, ...fuel.bark, fuel.endGrain, fuel.embers, fuel.grate]);
  lights.lightExteriorMaterials([casing.stone, casing.blackMetal, casing.gold, casing.glass]);
  group.add(volume.group, lights.group);
  // Fireplace coordinates put the breast's front face at z = 0.
  group.rotation.y = placement.rotationY;
  group.position.copy(placement.frontCenter);
  group.updateMatrixWorld(true);

  let fireTime = 0;
  for (let i = 0; i < WARMUP_STEPS; i++) {
    fireTime += 1 / 60;
    solver.advanceFire(1 / 60, fireTime, measureBurnState(fireTime));
  }

  const animate = (_time: number, delta: number): void => {
    // The first frame after a long synchronous build can report a negative delta.
    if (!(delta > 0)) return;
    fireTime += delta;
    const burn = measureBurnState(fireTime);
    solver.advanceFire(delta, fireTime, burn);
    volume.showFireFrame(solver.scalars.read.texture, fireTime, FLAME_EXPOSURE, burn.heat);
    lights.flickerWithFire(fireTime, burn, group.matrixWorld);
    materials.emberTime.value = fireTime;
    for (const { material, base } of materials.glowing) material.emissiveIntensity = base * (0.55 + 0.45 * burn.heat);
  };
  return { group, animate };
}
