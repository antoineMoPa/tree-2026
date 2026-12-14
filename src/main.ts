import {
  ACESFilmicToneMapping,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  PCFShadowMap,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  SpotLight,
  SRGBColorSpace,
  Timer,
  HalfFloatType,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { buildContactShadow, buildRoom, buildTreeStand, DEFAULT_ROOM_LAYOUT } from './room/buildRoom';
import { buildBarkMesh } from './tree/buildBarkMesh';
import { buildNeedleMesh, NEEDLE_DENSITY_PRESETS } from './tree/buildNeedleMesh';
import { DEFAULT_TREE_SHAPE, generateTreeSkeleton, type TreeSkeleton } from './tree/generateTreeSkeleton';
import { buildTreeLightString } from './decorations/buildTreeLightString';
import { buildUnderTreeVillage } from './decorations/buildUnderTreeVillage';
import { hangDecorationsOnTree } from './decorations/hangDecorationsOnTree';
import { hangCarouselOrnament } from './decorations/hangCarouselOrnament';
import '@fontsource/mountains-of-christmas/latin-700.css';
import '@fontsource/lora/latin-400.css';
import '@fontsource/lora/latin-700.css';
import './greeting/greeting.css';
import { readGreetingFromUrl } from './greeting/encodeGreeting';
import { mountGreetingBuilder } from './greeting/mountGreetingBuilder';
import { showGreetingCard } from './greeting/showGreetingCard';
import { updateSceneLightingForText } from './greeting/sceneLightingForText';
import { buildFallingSnow } from './effects/buildFallingSnow';
import { buildFireplace, FIREPLACE_CUTOUT } from './fireplace/buildFireplace';
import { buildChimneyBreast } from './room/buildChimneyBreast';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { attachInfiniteZoom } from './infiniteZoom/attachInfiniteZoom';
import { WARM_LIGHT } from './decorations/assets/materials';

type QualityLevel = keyof typeof NEEDLE_DENSITY_PRESETS;
const QUALITY: QualityLevel = 'medium';

function createRenderer(): WebGLRenderer {
  const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  // The scene is static: render the shadow maps once, not every frame.
  renderer.shadowMap.autoUpdate = false;
  document.body.appendChild(renderer.domElement);
  return renderer;
}

function addLights(scene: Scene): void {
  // Night: a faint cool ambient, the tree's own lights do the rest.
  scene.add(new HemisphereLight(new Color('#33405e'), new Color('#120c08'), 0.14));

  // Dim warm lamp from the front-right; still throws the tree's shadow on the corner.
  const key = new SpotLight(new Color('#ffb070'), 10, 0, 0.6, 0.85, 2);
  key.position.set(2.9, 3.3, 1.9);
  key.target.position.set(-0.3, 0.95, -0.3);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.near = 1.5;
  key.shadow.camera.far = 9;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.015;
  key.shadow.radius = 4;
  scene.add(key, key.target);

  // Moonlight through an unseen window on the left, no shadows.
  const fill = new DirectionalLight(new Color('#7d93c4'), 0.16);
  fill.position.set(-1, 2.2, 3);
  scene.add(fill);

  // Soft rim from behind-right to separate the silhouette from the wall.
  const rim = new DirectionalLight(new Color('#ffe2bd'), 0.12);
  rim.position.set(3, 2.5, -0.4);
  scene.add(rim);
}

function buildTree(quality: QualityLevel): { tree: Group; needleCount: number; skeleton: TreeSkeleton } {
  // Keep twig axes a needle's length (plus trim depth) away from the walls so needles don't poke through.
  const needleMargin = 0.06; // also clears the chair rail and baseboard
  const skeleton = generateTreeSkeleton(7, {
    ...DEFAULT_TREE_SHAPE,
    wallLimits: {
      minX: DEFAULT_ROOM_LAYOUT.leftWallX + needleMargin,
      minZ: DEFAULT_ROOM_LAYOUT.backWallZ + needleMargin,
    },
  });
  const needles = buildNeedleMesh(skeleton, NEEDLE_DENSITY_PRESETS[quality]);
  const tree = new Group();
  tree.add(buildBarkMesh(skeleton), needles);
  tree.position.y = 0.11; // trunk base sits inside the stand
  tree.name = 'tree';
  return { tree, needleCount: needles.count, skeleton };
}

/** HDR render target with MSAA, then bloom on what glows above 1 (bulbs, star, lamps), then tone mapping. */
function createComposer(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera): { composer: EffectComposer; bloom: UnrealBloomPass } {
  const size = renderer.getDrawingBufferSize(new Vector2());
  const target = new WebGLRenderTarget(size.x, size.y, { type: HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new Vector2(window.innerWidth, window.innerHeight), 0.5, 0.35, 1.0);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  return { composer, bloom };
}

function startApp(): void {
  const startTime = performance.now();
  const quality = QUALITY;
  const renderer = createRenderer();
  const scene = new Scene();
  scene.background = new Color('#07060a');

  const pmrem = new PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.05;
  pmrem.dispose();

  const camera = new PerspectiveCamera(34, window.innerWidth / window.innerHeight, 0.05, 40);
  camera.position.set(2.4, 1.4, 5.2);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(1.3, 1.05, -0.1);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minPolarAngle = 0.35;
  controls.maxPolarAngle = 1.62;
  // Stay in front of the corner: between the two walls' normals.
  controls.minAzimuthAngle = 0.05;
  controls.maxAzimuthAngle = 1.52;
  controls.update();

  addLights(scene);
  let mark = performance.now();
  const timings: string[] = [];
  const recordTiming = (label: string): void => {
    const now = performance.now();
    timings.push(`${label} ${Math.round(now - mark)}ms`);
    mark = now;
  };
  scene.add(buildRoom(), buildTreeStand(), buildContactShadow());
  recordTiming('room');
  const { tree, needleCount, skeleton } = buildTree(quality);
  recordTiming('tree');
  scene.add(tree);

  const animators: Array<(time: number, delta: number) => void> = [];
  const carousel = hangCarouselOrnament(skeleton);
  // Keep the carousel's whole drop (hook to base, ~14 cm) clear of other ornaments.
  const carouselClearance = [0, 0.07, 0.14].map((drop) => carousel.hangPoint.clone().setY(carousel.hangPoint.y - drop));
  const decorations = hangDecorationsOnTree(skeleton, carouselClearance);
  const lightString = buildTreeLightString(skeleton);
  tree.add(decorations.group, lightString.group, carousel.group);
  animators.push(carousel.animate);
  const village = buildUnderTreeVillage(DEFAULT_ROOM_LAYOUT.leftWallX, DEFAULT_ROOM_LAYOUT.backWallZ);
  scene.add(village.group);
  animators.push((time) => lightString.animate(time), village.animate);
  // Snow drifts through the part of the room in front of the corner.
  const fallingSnow = buildFallingSnow({
    min: new Vector3(DEFAULT_ROOM_LAYOUT.leftWallX + 0.05, 0, DEFAULT_ROOM_LAYOUT.backWallZ + 0.05),
    max: new Vector3(2.6, DEFAULT_ROOM_LAYOUT.wallHeight - 0.1, 2.6),
  });
  scene.add(fallingSnow.points);
  animators.push(fallingSnow.animate);
  recordTiming(`decorations (${decorations.drawCallsBefore} meshes → ${decorations.drawCallsAfter} batches, ${lightString.bulbCount} bulbs)`);
  // Chimney breast on the back wall, right of the tree, clear of the snow patch.
  const breast = { centerX: 2.6, width: 2.0, depth: FIREPLACE_CUTOUT.minimumBreastDepth, opening: FIREPLACE_CUTOUT.opening };
  const fireplace = buildFireplace(renderer, {
    frontCenter: new Vector3(breast.centerX, 0, DEFAULT_ROOM_LAYOUT.backWallZ + breast.depth),
    rotationY: 0,
  });
  scene.add(buildChimneyBreast(DEFAULT_ROOM_LAYOUT, breast), fireplace.group);
  animators.push(fireplace.animate);
  recordTiming('fireplace');
  // Static scene: shadow maps render once, after everything that casts is in place.
  renderer.shadowMap.needsUpdate = true;

  scene.updateMatrixWorld(true);
  const zoom = attachInfiniteZoom({
    renderer, scene, orbitCamera: camera, controls, window: village.portalWindow,
    glowColor: new Color(WARM_LIGHT).multiplyScalar(2.2),
  });
  const viewCamera = zoom.viewCamera;
  zoom.renderWindowViews(0);
  const { composer, bloom } = createComposer(renderer, scene, viewCamera);
  renderer.info.autoReset = false;
  const timer = new Timer();
  // The greeting text reflects and is lit by the scene: snapshot the frame (right after a render,
  // before the browser clears the drawing buffer) and where the tree's glow sits on screen.
  const TREE_GLOW_CENTER = new Vector3(0.08, 1.15, 0.08);
  let sceneCaptureRequested = false;
  let sceneCaptureTimer = 0;
  const captureSceneForTextLighting = (): void => {
    const snapshot = document.createElement('canvas');
    snapshot.width = Math.max(1, Math.round(window.innerWidth / 3));
    snapshot.height = Math.max(1, Math.round(window.innerHeight / 3));
    snapshot.getContext('2d')?.drawImage(renderer.domElement, 0, 0, snapshot.width, snapshot.height);
    const glow = TREE_GLOW_CENTER.clone().project(viewCamera);
    updateSceneLightingForText({
      snapshot,
      lightScreen: { x: ((glow.x + 1) / 2) * window.innerWidth, y: ((1 - glow.y) / 2) * window.innerHeight },
    });
  };
  const requestSceneCaptureWhenStill = (): void => {
    clearTimeout(sceneCaptureTimer);
    sceneCaptureTimer = window.setTimeout(() => {
      sceneCaptureRequested = true;
    }, 500);
  };

  let frameRequested = false;
  const renderFrame = (timestamp: number): void => {
    frameRequested = false;
    timer.update(timestamp);
    const delta = Math.min(timer.getDelta(), 0.1);
    for (const animate of animators) animate(timer.getElapsed(), delta);
    controls.update();
    renderer.info.reset();
    zoom.renderWindowViews(delta);
    fadeTextWithZoom(zoom.readZoomLevel());
    composer.render(delta);
    if (sceneCaptureRequested) {
      sceneCaptureRequested = false;
      captureSceneForTextLighting();
    }
    // The train, bulbs and snow move: draw every frame.
    requestRenderFrame();
  };
  const requestRenderFrame = (): void => {
    if (frameRequested) return;
    frameRequested = true;
    requestAnimationFrame(renderFrame);
  };
  controls.addEventListener('change', requestSceneCaptureWhenStill);
  renderer.domElement.addEventListener('wheel', requestSceneCaptureWhenStill);
  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    composer.setSize(window.innerWidth, window.innerHeight);
    zoom.resize();
    bloom.resolution.set(window.innerWidth, window.innerHeight);
    requestRenderFrame();
    requestSceneCaptureWhenStill();
  });

  composer.render(0);
  captureSceneForTextLighting();
  recordTiming('first frame');
  requestRenderFrame();
  console.info(timings.join(' · '));
  const buildMs = Math.round(performance.now() - startTime);
  const info = renderer.info.render;
  console.info(`${quality} · ${needleCount.toLocaleString()} needles · ${(info.triangles / 1e6).toFixed(2)}M tris · ${info.calls} draws · built in ${buildMs} ms`);
  hideLoadingSpinner();
  showGreetingOrBuilder();
  Object.assign(window, {
    treeReady: true,
    jumpToZoom: zoom.jumpToZoom,
    /** Debug: average GPU+CPU time of one full frame, in ms. */
    measureFrameMs: (frames = 30): number => {
      const gl = renderer.getContext();
      const begin = performance.now();
      const pixel = new Uint8Array(4);
      for (let i = 0; i < frames; i++) composer.render(1 / 60);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); // blocks until the GPU is done
      return (performance.now() - begin) / frames;
    },
  });
}

/** The greeting fades out over the first steps of a zoom, and comes back once zoomed fully out. */
const TEXT_FADE_ZOOM_SPAN = 0.15;
let textOpacity = 1;
function fadeTextWithZoom(zoomLevel: number): void {
  const opacity = Math.round(Math.max(0, 1 - zoomLevel / TEXT_FADE_ZOOM_SPAN) * 100) / 100;
  if (opacity === textOpacity) return;
  textOpacity = opacity;
  document.documentElement.style.setProperty('--zoom-text-opacity', String(opacity));
}

/** `?builder` opens the message editor; `?m=…` shows a friend's personal greeting. */
function showGreetingOrBuilder(): void {
  if (new URLSearchParams(location.search).has('builder')) {
    mountGreetingBuilder();
    return;
  }
  const greeting = readGreetingFromUrl();
  if (greeting) showGreetingCard(greeting);
}

function hideLoadingSpinner(): void {
  const spinner = document.getElementById('loader');
  if (!spinner) return;
  spinner.classList.add('done');
  spinner.addEventListener('transitionend', () => spinner.remove(), { once: true });
}

// Let the browser paint the spinner before the (synchronous) scene build blocks the main thread.
requestAnimationFrame(() => setTimeout(startApp, 0));
