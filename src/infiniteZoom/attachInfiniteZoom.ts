import { Color, PerspectiveCamera, Plane, Quaternion, Vector2, Vector3, type Scene, type Texture, type WebGLRenderer } from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { OpenHouseWindow } from '../decorations/assets/kinds/house';
import { createSelfSimilarMap, type CameraPose, type SelfSimilarMap } from './selfSimilarMap';
import { clipCameraNearPlaneToPlane, createWindowPortal, type ScreenRect } from './windowPortal';

/**
 * Wheel / trackpad zoom that dives into a tiny house's window, where the same room waits, forever.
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
  /** Debug: sets the zoom level at once (no easing). */
  jumpToZoom(level: number): void;
}

/** Zoom levels per wheel pixel (one level = one window deeper). */
const ZOOM_PER_PIXEL = 0.0004;
/** Over the first part of a level, the camera glides from wherever the user orbited to the home view. */
const GLIDE_TO_HOME_SPAN = 0.35;
const ZOOM_EASING_RATE = 9;
/** A window smaller than this many pixels on screen shows its glow, not another render. */
const MIN_PORTAL_PIXELS = 2;

function copyPose(camera: PerspectiveCamera): CameraPose {
  return { position: camera.position.clone(), quaternion: camera.quaternion.clone() };
}

function easeInOut(x: number): number {
  const t = Math.min(Math.max(x, 0), 1);
  return t * t * (3 - 2 * t);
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
  renderer.domElement.addEventListener('wheel', (event) => {
    event.preventDefault();
    zoomTarget = Math.max(0, zoomTarget - readWheelPixels(event) * ZOOM_PER_PIXEL);
  }, { passive: false });

  const viewCamera = new PerspectiveCamera();
  const levelCameras = [new PerspectiveCamera(), new PerspectiveCamera()];
  const basePose: CameraPose = { position: new Vector3(), quaternion: new Quaternion() };
  const clipPlane = new Plane();
  const bufferSize = new Vector2();

  /** Camera k windows deeper than the outer room: the scene seen from M^(progress − k)(base). */
  const placeCameraAtDepth = (camera: PerspectiveCamera, progress: number, depth: number): PerspectiveCamera => {
    const power = progress - depth;
    map.applyMapPowerToPose(basePose, power, camera);
    const scale = map.scale ** power;
    camera.fov = orbitCamera.fov;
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
      zoom += (zoomTarget - zoom) * (1 - Math.exp(-delta * ZOOM_EASING_RATE));
      if (Math.abs(zoomTarget - zoom) < 1e-5) zoom = zoomTarget;
      controls.enabled = zoom === 0 && zoomTarget === 0;

      const level = Math.floor(zoom);
      const progress = zoom - level;
      const glide = level === 0 ? easeInOut(progress / GLIDE_TO_HOME_SPAN) : 1;
      basePose.position.lerpVectors(orbitCamera.position, home.position, glide);
      basePose.quaternion.slerpQuaternions(orbitCamera.quaternion, home.quaternion, glide);

      // Once the window fills the view, render straight from the room behind it.
      let depth = 0;
      while (depth < 2 && portal.isViewFilledByWindow(placeCameraAtDepth(viewCamera, progress, depth))) depth++;
      placeCameraAtDepth(viewCamera, progress, depth);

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
      portal.showInWindow(nearView);
    },
    readZoomLevel: () => zoom,
    jumpToZoom(level) {
      zoom = zoomTarget = Math.max(0, level);
    },
    resize() {
      portal.resize();
      if (zoom === 0) map = buildMap();
    },
  };
}
