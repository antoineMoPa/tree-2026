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
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { buildContactShadow, buildRoom, buildTreeStand, DEFAULT_ROOM_LAYOUT } from './room/buildRoom';
import { buildBarkMesh } from './tree/buildBarkMesh';
import { buildNeedleMesh, NEEDLE_DENSITY_PRESETS } from './tree/buildNeedleMesh';
import { DEFAULT_TREE_SHAPE, generateTreeSkeleton } from './tree/generateTreeSkeleton';

type QualityLevel = keyof typeof NEEDLE_DENSITY_PRESETS;

function readQualityFromUrl(): QualityLevel {
  const value = new URLSearchParams(location.search).get('q');
  return value === 'low' || value === 'high' ? value : 'medium';
}

function createRenderer(): WebGLRenderer {
  const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  // The scene is static: render the shadow maps once, not every frame.
  renderer.shadowMap.autoUpdate = false;
  document.body.appendChild(renderer.domElement);
  return renderer;
}

function addLights(scene: Scene): void {
  scene.add(new HemisphereLight(new Color('#ffe6c7'), new Color('#3b2a1c'), 0.3));

  // Warm key light from the front-right ceiling; throws the tree's shadow on the corner.
  const key = new SpotLight(new Color('#ffcf9a'), 120, 0, 0.6, 0.85, 2);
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

  // Cool window-like fill from the left, no shadows.
  const fill = new DirectionalLight(new Color('#a9bcd6'), 0.55);
  fill.position.set(-1, 2.2, 3);
  scene.add(fill);

  // Soft rim from behind-right to separate the silhouette from the wall.
  const rim = new DirectionalLight(new Color('#ffe2bd'), 0.6);
  rim.position.set(3, 2.5, -0.4);
  scene.add(rim);
}

function buildTree(quality: QualityLevel): { tree: Group; needleCount: number } {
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
  return { tree, needleCount: needles.count };
}

function startApp(): void {
  const startTime = performance.now();
  const quality = readQualityFromUrl();
  const renderer = createRenderer();
  const scene = new Scene();
  scene.background = new Color('#14100c');

  const pmrem = new PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.16;
  pmrem.dispose();

  const camera = new PerspectiveCamera(34, window.innerWidth / window.innerHeight, 0.05, 40);
  camera.position.set(2.6, 1.35, 3.3);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(-0.05, 1.05, -0.1);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 1.0;
  controls.maxDistance = 6.5;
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
  const { tree, needleCount } = buildTree(quality);
  recordTiming('tree');
  scene.add(tree);
  renderer.shadowMap.needsUpdate = true;

  // Render on demand: frames are drawn only while the camera moves.
  let frameRequested = false;
  const renderFrame = (): void => {
    frameRequested = false;
    const stillMoving = controls.update();
    renderer.render(scene, camera);
    if (stillMoving) requestRenderFrame();
  };
  const requestRenderFrame = (): void => {
    if (frameRequested) return;
    frameRequested = true;
    requestAnimationFrame(renderFrame);
  };
  controls.addEventListener('change', requestRenderFrame);
  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    requestRenderFrame();
  });

  renderer.render(scene, camera);
  recordTiming('first frame');
  console.info(timings.join(' · '));
  const buildMs = Math.round(performance.now() - startTime);
  const stats = document.getElementById('stats');
  if (stats) {
    const info = renderer.info.render;
    stats.textContent = `${quality} · ${needleCount.toLocaleString()} needles · ${(info.triangles / 1e6).toFixed(2)}M tris · ${info.calls} draws · built in ${buildMs} ms · ?q=low|medium|high`;
  }
  Object.assign(window, {
    treeReady: true,
    /** Debug: average GPU+CPU time of one full frame, in ms. */
    measureFrameMs: (frames = 30): number => {
      const gl = renderer.getContext();
      const begin = performance.now();
      const pixel = new Uint8Array(4);
      for (let i = 0; i < frames; i++) renderer.render(scene, camera);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); // blocks until the GPU is done
      return (performance.now() - begin) / frames;
    },
  });
}

startApp();
