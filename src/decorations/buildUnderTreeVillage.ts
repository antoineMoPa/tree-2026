import * as THREE from 'three';
import { PartKit } from './assets/parts';
import { createSeededRng } from './assets/rng';
import { buildStreetlamp, type LampParams } from './assets/kinds/streetlamp';
import { buildTrain, createOvalTrackPath } from './assets/kinds/train';
import { buildTrainTunnelHill } from './buildTrainTunnelHill';
import { buildHouse, houseAsset, type HouseParams, type OpenHouseWindow } from './assets/kinds/house';
import { ribbonsAsset } from './assets/kinds/ribbons';
import { WARM_LIGHT } from './assets/materials';
import { CENTIMETERS_TO_METERS } from './hangDecorationsOnTree';
import { mergeStaticMeshesByMaterial } from './mergeStaticMeshesByMaterial';
import { GROVE_SWITCH } from '../infiniteZoom/frameCinematicDive';
import { buildChimneySmoke } from './buildChimneySmoke';
import { buildSnowyFirs, type FirSpot, type SnowyFirs } from './snowyFirs/buildSnowyFirs';
import { scatterFirsAroundSpike } from './snowyFirs/scatterFirsAroundSpike';
import { buildFoamSnowPatch, isOverSnowPatch, SNOW_PATCH_TOP } from './buildFoamSnowPatch';
import { createHouseSurfaceLibrary, type HouseSurfaceLibrary } from './assets/houseSurfaces/bakeHouseSurfaces';
import { applyPlanarSurfaceUvs, bakeVertexOcclusion } from './assets/houseSurfaces/finishHouseSurfaces';
import { createChristmasMaterials, type ChristmasMaterials } from './assets/kinds/houseChristmas';
import { buildRockSpike, traceSpikeFoot } from './rockSpike/buildRockSpike';
import { DEFAULT_ROCK_SPIKE } from './rockSpike/shapeRockSpike';
import { bakeSnowContactShadows, measureShadowFootprint, moveFootprintsToWorld, type ShadowFootprint } from './bakeSnowContactShadows';

/** The glowing tree, the main light at night: baked shadows fall away from it (room meters). */
const TREE_LIGHT_CENTER = new THREE.Vector3(0.08, 0, 0.08);

/**
 * The village under the tree: a foam snow blanket, an O-scale train looping around the stand, and streetlamps.
 * Three gifts sit inside the loop near the stand; tiny houses stand outside it, further out.
 */

/** Houses in track-local cm, outside the oval; they face local +x, toward the room. */
const HOUSE_SPOTS_CM: ReadonlyArray<{ x: number; z: number; seed: number }> = [
  { x: 75, z: -50, seed: 3 },
  { x: 60, z: 62, seed: 14 },
  { x: 25, z: 76, seed: 27 },
];

/** This house's front window opens onto a tiny copy of the room: the infinite zoom dives through it. */
const PORTAL_HOUSE_SEED = 3;
/** The portal house stands on a spike of rock; its base plate's top, at this height in the house, becomes the rock's top (cm). */
const HOUSE_BASE_TOP_CM = 0.5;
/** The foam dips up to SNOW_PATCH_TOP below where houses stand: sink their base plates that deep (cm). */
const HOUSE_FOUNDATION_CM = 2.5;

/**
 * Real-size gifts (10–22 cm) read tiny next to a 2 m tree, so they're shown 1.5× larger.
 * Clustered (big one in the middle, two to the sides) between the stand and the front curve:
 * a row of that size would run over the rails. Track-local cm.
 */
const GIFT_SCALE = 1.5;
/** The foam dips below where gifts stand: sink them ~1 inch so they rest in it instead of floating (cm). */
const GIFT_SINK_CM = 2.5;
const GIFT_SPOTS_CM: ReadonlyArray<{ x: number; z: number; turn: number }> = [
  { x: 24, z: 0, turn: Math.PI / 2 + 0.15 },
  { x: 18, z: -26, turn: Math.PI / 2 - 0.35 },
  { x: 30, z: 25, turn: Math.PI / 2 + 0.4 },
];

/** Oval track along the room diagonal, centered in front of the trunk (meters, room space). */
const TRACK_CENTER = new THREE.Vector3(0.18, 0, 0.18);
const TRACK_RADIUS_CM = 45;
const TRACK_STRAIGHT_CM = 40;

/** Lamp spots in track-local centimeters (x runs along the straights, toward the room). */
const LAMP_SPOTS_CM: ReadonlyArray<readonly [number, number]> = [
  [12, 62],
  [6, -60],
  [92, 10],
];

export interface UnderTreeVillage {
  group: THREE.Group;
  portalWindow: OpenHouseWindow;
  /** Dresses the village for a point of the dive: smoke lit by `daylight`, the whole grove from GROVE_SWITCH on. (0, 0) = the room at rest. */
  followDive(daylight: number, progress: number): void;
  animate(time: number, delta: number): void;
}

const LAMP_PARAMS: LampParams = {
  seed: 9, style: 'victorian', height: 8, poleColor: '#1d2420', lightColor: WARM_LIGHT, intensity: 3, wreath: true, garland: false, snow: true,
};

function buildHouses(surfaces: HouseSurfaceLibrary, christmas: ChristmasMaterials): { group: THREE.Group; animators: Array<(time: number) => void>; footprints: ShadowFootprint[]; portalWindow: OpenHouseWindow; spikeFrame: THREE.Object3D; lightSmoke(daylight: number): void } {
  const kit = new PartKit();
  const houses = kit.root;
  const animators: Array<(time: number) => void> = [];
  let portalWindow: OpenHouseWindow | null = null;
  const footprints: ShadowFootprint[] = [];
  let spikeFrame: THREE.Object3D | null = null;
  let flue: THREE.Object3D | null = null;
  for (const spot of HOUSE_SPOTS_CM) {
    const isPortalHouse = spot.seed === PORTAL_HOUSE_SEED;
    const house = new THREE.Group();
    house.position.set(spot.x, 0, spot.z);
    house.rotation.y = Math.PI / 2 + ((spot.seed % 5) - 2) * 0.12;
    houses.add(house);
    const params: HouseParams = { ...(houseAsset.defaults as HouseParams), seed: spot.seed, style: 'random', floors: spot.seed === 14 ? 2 : 1 };
    // No point light per house: the lit panes glow (bloom) and cast a fake light pool on the snow.
    const built = buildHouse(kit, house, createSeededRng(spot.seed), params, false, {
      openWindow: isPortalHouse, perched: isPortalHouse, foundationDepth: HOUSE_FOUNDATION_CM, surfaces, christmas,
    });
    applyPlanarSurfaceUvs(house);
    bakeVertexOcclusion(house);
    if (built.animate) animators.push(built.animate);
    portalWindow ??= built.openWindow;
    if (isPortalHouse) {
      const spike = new THREE.Group();
      spike.position.copy(house.position);
      spike.rotation.copy(house.rotation);
      houses.add(spike);
      buildRockSpike(kit, spike, DEFAULT_ROCK_SPIKE, { halfWidth: params.width / 2 + 0.15, halfDepth: params.depth / 2 + 0.15, doorX: built.doorX }, surfaces, christmas);
      spikeFrame = spike;
      flue = built.flue;
      house.position.y = DEFAULT_ROCK_SPIKE.height - HOUSE_BASE_TOP_CM;
      footprints.push({ corners: traceSpikeFoot(spike, DEFAULT_ROCK_SPIKE, houses), height: DEFAULT_ROCK_SPIKE.height });
    } else {
      footprints.push(measureShadowFootprint(house, houses));
    }
  }
  if (!portalWindow) throw new Error(`House ${PORTAL_HOUSE_SEED} has no open window`);
  // Pane materials keep their identity through batching, so the fireplace flicker still works.
  mergeStaticMeshesByMaterial(houses);
  if (!spikeFrame) throw new Error(`House ${PORTAL_HOUSE_SEED} has no rock spike`);
  const smoke = buildChimneySmoke();
  if (flue) (flue as THREE.Object3D).add(smoke.mesh);
  animators.push(smoke.animate);
  return { group: houses, animators, footprints, portalWindow, spikeFrame, lightSmoke: smoke.lightSmoke };
}

/** Firs around the home's rock, wherever the foam is free: off the rails, clear of gifts, lamps and other houses. */
function buildSpikeFirs(spikeFrame: THREE.Object3D, village: THREE.Object3D, wallX: number, wallZ: number): { firs: SnowyFirs; standing: ShadowFootprint[]; hidden: ShadowFootprint[] } {
  village.updateMatrixWorld(true);
  spikeFrame.updateMatrix();
  const local = new THREE.Vector3(), room = new THREE.Vector3();
  const obstacles = [
    ...GIFT_SPOTS_CM.map(({ x, z }) => ({ x, z, clearance: 22 })),
    ...LAMP_SPOTS_CM.map(([x, z]) => ({ x, z, clearance: 7 })),
    ...HOUSE_SPOTS_CM.filter(({ seed }) => seed !== PORTAL_HOUSE_SEED).map(({ x, z }) => ({ x, z, clearance: 16 })),
  ];
  const isFree = (x: number, z: number): boolean => {
    local.set(x, 0, z).applyMatrix4(spikeFrame.matrix);
    const alongStraight = Math.max(0, Math.abs(local.x) - TRACK_STRAIGHT_CM / 2);
    if (Math.abs(Math.hypot(alongStraight, local.z) - TRACK_RADIUS_CM) < 8) return false;
    if (obstacles.some((o) => Math.hypot(o.x - local.x, o.z - local.z) < o.clearance)) return false;
    room.copy(local).applyMatrix4(village.matrixWorld);
    return isOverSnowPatch(room.x, room.z, wallX, wallZ, 0.07);
  };
  const moveToVillage = (spot: FirSpot): FirSpot => {
    local.set(spot.x, 0, spot.z).applyMatrix4(spikeFrame.matrix);
    return { ...spot, x: local.x, z: local.z };
  };
  const { standing, hidden } = scatterFirsAroundSpike(isFree);
  const standingSpots = standing.map(moveToVillage), hiddenSpots = hidden.map(moveToVillage);
  const traceFir = ({ x, z, height }: FirSpot): ShadowFootprint => ({
    height: height * 0.6,
    corners: Array.from({ length: 8 }, (_, i) => new THREE.Vector3(x + Math.cos(i * Math.PI / 4) * height * 0.2, 0, z + Math.sin(i * Math.PI / 4) * height * 0.2)),
  });
  return {
    firs: buildSnowyFirs(standingSpots, hiddenSpots),
    standing: standingSpots.map(traceFir),
    hidden: hiddenSpots.map(traceFir),
  };
}

function buildGifts(): { group: THREE.Group; footprints: ShadowFootprint[] } {
  const kit = new PartKit();
  const gifts = kit.root;
  ribbonsAsset.build({ params: { ...ribbonsAsset.defaults }, rng: createSeededRng(Number(ribbonsAsset.defaults.seed)), kit, inGallery: true });
  // The asset lays its gifts out in a row; regroup them as a cluster, fronts toward the room.
  gifts.children.forEach((gift, i) => {
    const spot = GIFT_SPOTS_CM[i];
    if (!spot) return;
    gift.position.set(spot.x, -GIFT_SINK_CM, spot.z);
    gift.rotation.y = spot.turn;
    gift.scale.setScalar(GIFT_SCALE);
  });
  const footprints = [...gifts.children].map((gift) => measureShadowFootprint(gift, gifts));
  mergeStaticMeshesByMaterial(gifts);
  return { group: gifts, footprints };
}

function buildStreetlamps(): THREE.Group {
  const kit = new PartKit();
  const lamps = kit.root;
  const rng = createSeededRng(9);
  LAMP_SPOTS_CM.forEach(([x, z], i) => {
    const lamp = new THREE.Group();
    lamp.position.set(x, 0, z);
    lamp.rotation.y = i * 1.3;
    lamps.add(lamp);
    const style = i === 2 ? 'double' : 'victorian';
    buildStreetlamp(kit, lamp, rng, { ...LAMP_PARAMS, style, seed: 9 + i }, false);
  });
  mergeStaticMeshesByMaterial(lamps);
  return lamps;
}

export function buildUnderTreeVillage(renderer: THREE.WebGLRenderer, wallX: number, wallZ: number): UnderTreeVillage {
  const scene = new THREE.Group();
  scene.name = 'under-tree-village';
  const snow = buildFoamSnowPatch(wallX, wallZ);
  scene.add(snow);

  const village = new THREE.Group();
  scene.add(village);
  village.position.copy(TRACK_CENTER);
  village.position.y = SNOW_PATCH_TOP; // everything stands on the foam
  // The track's straights run along local x; turn them toward the room diagonal.
  village.rotation.y = -Math.PI / 4;
  village.scale.setScalar(CENTIMETERS_TO_METERS);

  const surfaces = createHouseSurfaceLibrary(renderer);
  const christmas = createChristmasMaterials(surfaces.createSurfaceMaterial('snow', '#f4f7ff'), new THREE.Color(WARM_LIGHT));
  const trainKit = new PartKit();
  const train = buildTrain(trainKit, trainKit.root, createSeededRng(2), {
    seed: 2, radius: TRACK_RADIUS_CM, straight: TRACK_STRAIGHT_CM, wagons: 3, speed: 9, locoColor: '#141517', headlight: true,
  }, false, { surfaces, christmas });
  // Shadow maps render once for the static scene; moving cars use their blob shadows instead.
  trainKit.root.traverse((object) => {
    object.castShadow = false;
  });
  // Each car moves as one rigid body: batch its parts, keep the spinning wheelsets and the moving rods separate.
  const movingParts = new Set(['wheel', 'side_rod', 'main_rod', 'piston_rod']);
  for (const car of [...trainKit.root.children]) {
    if (!(car instanceof THREE.Group)) continue;
    applyPlanarSurfaceUvs(car);
    bakeVertexOcclusion(car);
    mergeStaticMeshesByMaterial(car, (mesh) => movingParts.has(mesh.name));
  }
  // Snow hill over the back curve (behind the stand): from 8 cm before the curve to 8 cm after it.
  const trackPath = createOvalTrackPath(TRACK_RADIUS_CM, TRACK_STRAIGHT_CM);
  const backCurveStart = 2 * TRACK_STRAIGHT_CM + Math.PI * TRACK_RADIUS_CM;
  village.add(buildTrainTunnelHill(trackPath, { start: backCurveStart - 8, end: trackPath.length + 8 }));
  const houses = buildHouses(surfaces, christmas);
  const gifts = buildGifts();
  const grove = buildSpikeFirs(houses.spikeFrame, village, wallX, wallZ);
  village.add(trainKit.root, buildStreetlamps(), houses.group, gifts.group, grove.firs.mesh);
  scene.updateMatrixWorld(true);
  const fadeHiddenFirShadows = bakeSnowContactShadows(snow, [
    ...moveFootprintsToWorld(houses.footprints, houses.group),
    ...moveFootprintsToWorld(gifts.footprints, gifts.group),
    ...moveFootprintsToWorld(grove.standing, village),
  ], moveFootprintsToWorld(grove.hidden, village), TREE_LIGHT_CENTER);

  return {
    group: scene,
    portalWindow: houses.portalWindow,
    followDive(daylight, progress) {
      houses.lightSmoke(daylight);
      const isWhole = progress >= GROVE_SWITCH;
      grove.firs.showWholeGrove(isWhole);
      fadeHiddenFirShadows(isWhole ? 1 : 0);
    },
    animate: (time, delta) => {
      train.animate?.(time, delta);
      for (const animate of houses.animators) animate(time);
    },
  };
}
