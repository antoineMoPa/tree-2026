import { Color, MathUtils, PerspectiveCamera, Plane, Quaternion, Vector2, Vector3, type Scene, type Texture, type WebGLRenderer } from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { OpenHouseWindow } from '../decorations/assets/kinds/house';
import { ROOM_LAYER } from '../atmosphere/sceneLayers';
import type { WinterViewState } from '../atmosphere/winterScenePass';
import { attachTouchZoom } from './attachTouchZoom';
import { blendPoseTowardShot, measureCinematicFov, measureCinematicWeight } from './frameCinematicDive';
import { createSelfSimilarMap, type CameraPose, type SelfSimilarMap } from './selfSimilarMap';
import { clipCameraNearPlaneToPlane, createWindowPortal, type ScreenRect } from './windowPortal';

/**
 * Wheel / trackpad / touch zoom that dives into a tiny house's window, where the same room waits, forever.
 * The scene exists once: the room inside the window is the same scene drawn again from a camera
 * scaled up by the self-similar map, shown through a portal quad. Zoom level z: integer part = how
 * many windows deep, fraction = progress toward the next window.
 */

export interface InfiniteZoom {
  /** The camera to render with: the orbit camera's pose, carried through the zoom. */
  viewCamera: PerspectiveCamera;
  /** Each frame, after controls.update() and before the main render: draws the views behind the window. */
  renderWindowViews(delta: number): void;
  resize(): void;
  /** Current zoom level: 0 at rest, +1 per window. */
  readZoomLevel(): number;
  /** Where `viewCamera` stands between the room it is in and the window ahead. */
  readViewState(): WinterViewState;
  /** Debug: sets the zoom level at once (no easing). */
  jumpToZoom(level: number): void;
}

/** Zoom levels per wheel pixel (one level = one window deeper). */
const ZOOM_PER_PIXEL = 0.0004;
/** Over the first part of a level, the camera glides from wherever the user orbited to the home view. */
const GLIDE_TO_HOME_SPAN = 0.32;
/** The wheel moves in steps: three eases in a row keep even the zoom's acceleration continuous. */
const ZOOM_EASING_RATE = 18;
/** A window smaller than this many pixels on screen shows its glow, not another render. */
const MIN_PORTAL_PIXELS = 2;

function copyPose(camera: PerspectiveCamera): CameraPose {
  return { position: camera.position.clone(), quaternion: camera.quaternion.clone() };
}

function easeInOut(x: number): number {
  const t = Math.min(Math.max(x, 0), 1);
  return t * t * (3 - 2 * t);
}

/** Full while the house stands in daylight; gone at rest and at the window, where the room must look like itself. */
function measureLampGlow(progress: number): number {
  return easeInOut((progress - 0.05) / 0.24) * (1 - easeInOut((progress - 0.66) / 0.28));
}

function readWheelPixels(event: WheelEvent): number {
  const unit = event.deltaMode === 1 ? 33 : event.deltaMode === 2 ? 800 : 1;
  // Trackpad pinch arrives as ctrl+wheel with small deltas.
  return event.deltaY * unit * (event.ctrlKey ? 6 : 1);
}

export function attachInfiniteZoom(options: {
  renderer: WebGLRenderer;
  scene: Scene;
  orbitCamera: PerspectiveCamera;
  controls: OrbitControls;
  window: OpenHouseWindow;
  glowColor: Color;
  /** The room stays dark around the house all the way: its window needs no extra glow. */
  staysIndoors: boolean;
}): InfiniteZoom {
  const { renderer, scene, orbitCamera, controls } = options;
  controls.enableZoom = false;
  const home = copyPose(orbitCamera);
  const baseNear = orbitCamera.near;
  const baseFar = orbitCamera.far;

  const portal = createWindowPortal(renderer, options.window.anchor, options.window, options.glowColor);
  const buildMap = (): SelfSimilarMap => {
    const anchor = options.window.anchor;
    anchor.updateWorldMatrix(true, false);
    const worldScale = new Vector3().setFromMatrixScale(anchor.matrixWorld).x;
    return createSelfSimilarMap(home, {
      center: anchor.getWorldPosition(new Vector3()),
      normal: new Vector3(0, 0, 1).applyQuaternion(anchor.getWorldQuaternion(new Quaternion())).normalize(),
      clearHalfWidth: options.window.clearHalfWidth * worldScale,
      clearHalfHeight: options.window.clearHalfHeight * worldScale,
    }, orbitCamera.fov, orbitCamera.aspect);
  };
  let map = buildMap();

  let zoom = 0;
  let zoomTarget = 0;
  const easedZoom = [0, 0];
  const zoomBy = (levels: number): void => {
    zoomTarget = Math.max(0, zoomTarget + levels);
  };
  renderer.domElement.addEventListener('wheel', (event) => {
    event.preventDefault();
    zoomBy(-readWheelPixels(event) * ZOOM_PER_PIXEL);
  }, { passive: false });
  const touchZoom = attachTouchZoom(renderer.domElement, controls, zoomBy);

  const viewCamera = new PerspectiveCamera();
  const levelCameras = [new PerspectiveCamera(), new PerspectiveCamera()];
  // Rooms seen through a window, like the one at rest, show their walls.
  for (const camera of [viewCamera, ...levelCameras]) camera.layers.enable(ROOM_LAYER);
  let viewProgress = 0;
  let viewFov = orbitCamera.fov;
  const divePose: CameraPose = { position: new Vector3(), quaternion: new Quaternion() };
  const windowCenter = new Vector3();
  const basePose: CameraPose = { position: new Vector3(), quaternion: new Quaternion() };
  const clipPlane = new Plane();
  const bufferSize = new Vector2();

  /** Camera k windows deeper than the outer room: the scene seen from M^(progress − k)(base). */
  const placeCameraAtDepth = (camera: PerspectiveCamera, progress: number, depth: number): PerspectiveCamera => {
    const power = progress - depth;
    map.applyMapPowerToPose(basePose, power, camera);
    const scale = map.scale ** power;
    camera.fov = viewFov;
    camera.aspect = orbitCamera.aspect;
    camera.near = baseNear * Math.min(1, scale);
    camera.far = baseFar * Math.max(1, scale);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    // Behind a window, only what lies past the window's plane is in view.
    if (depth > 0) clipCameraNearPlaneToPlane(camera, map.applyMapPowerToPlane(map.windowPlane, -depth, clipPlane));
    return camera;
  };

  return {
    viewCamera,
    renderWindowViews(delta) {
      touchZoom.advanceMomentum(delta);
      const follow = 1 - Math.exp(-delta * ZOOM_EASING_RATE);
      easedZoom[0]! += (zoomTarget - easedZoom[0]!) * follow;
      easedZoom[1]! += (easedZoom[0]! - easedZoom[1]!) * follow;
      zoom += (easedZoom[1]! - zoom) * follow;
      if (Math.max(...[...easedZoom, zoom].map((value) => Math.abs(zoomTarget - value))) < 1e-5) zoom = zoomTarget;
      controls.enabled = zoom === 0 && zoomTarget === 0;

      const level = Math.floor(zoom);
      const progress = zoom - level;
      const glide = level === 0 ? MathUtils.smootherstep(progress, 0, GLIDE_TO_HOME_SPAN) : 1;
      basePose.position.lerpVectors(orbitCamera.position, home.position, glide);
      basePose.quaternion.slerpQuaternions(orbitCamera.quaternion, home.quaternion, glide);

      // The shot is framed in this room, then carried back to the base pose, so views behind the window follow it.
      const weight = measureCinematicWeight(progress);
      viewFov = measureCinematicFov(orbitCamera.fov, weight);
      if (weight > 0) {
        map.applyMapPowerToPose(basePose, progress, divePose);
        blendPoseTowardShot(divePose, options.window.anchor.getWorldPosition(windowCenter), orbitCamera.fov, progress);
        map.applyMapPowerToPose(divePose, -progress, basePose);
      }

      // Once the window fills the view, render straight from the room behind it.
      let depth = 0;
      while (depth < 2 && portal.isViewFilledByWindow(placeCameraAtDepth(viewCamera, progress, depth))) depth++;
      placeCameraAtDepth(viewCamera, progress, depth);
      viewProgress = progress - depth;

      const size = renderer.getDrawingBufferSize(bufferSize);
      const fullScreen: ScreenRect = { x: 0, y: 0, width: size.x, height: size.y };
      const isWorthRendering = (rect: ScreenRect | null): rect is ScreenRect => !!rect && rect.width * rect.height >= MIN_PORTAL_PIXELS ** 2;
      const nearRect = portal.measureWindowOnScreen(viewCamera, fullScreen);
      const nearCamera = placeCameraAtDepth(levelCameras[0]!, progress, depth + 1);
      const farRect = isWorthRendering(nearRect) ? portal.measureWindowOnScreen(nearCamera, nearRect) : null;

      let farView: Texture | null = null;
      if (isWorthRendering(farRect)) {
        portal.showInWindow(null);
        farView = portal.renderViewIntoSlot(scene, placeCameraAtDepth(levelCameras[1]!, progress, depth + 2), 1, farRect);
      }
      let nearView: Texture | null = null;
      if (isWorthRendering(nearRect)) {
        portal.showInWindow(farView);
        nearView = portal.renderViewIntoSlot(scene, nearCamera, 0, nearRect);
      }
      portal.showInWindow(nearView, options.staysIndoors ? 0 : measureLampGlow(viewProgress));
    },
    readZoomLevel: () => zoom,
    readViewState: () => ({
      progress: viewProgress,
      focusDistance: viewCamera.position.distanceTo(options.window.anchor.getWorldPosition(new Vector3())),
      diveLog: -viewProgress * Math.log(map.scale),
    }),
    jumpToZoom(level) {
      zoom = zoomTarget = Math.max(0, level);
      easedZoom.fill(zoom);
    },
    resize() {
      portal.resize();
      if (zoom === 0) map = buildMap();
    },
  };
}
