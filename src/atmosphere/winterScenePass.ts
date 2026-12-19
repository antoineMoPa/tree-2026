import {
  DepthTexture, HalfFloatType, MathUtils, WebGLRenderTarget, type PerspectiveCamera, type Scene, type WebGLRenderer,
} from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { createShaderPassMaterial } from '../fireplace/core/gpu-pass';
import type { WinterOutdoors } from './buildWinterOutdoors';
import { OUTDOORS_LAYER, ROOM_LAYER } from './sceneLayers';
import { WINTER_AIR_SHADER } from './winterAirShader';

/** Where the view stands in the zoom, read before each render. */
export interface WinterViewState {
  /** Progress toward the window ahead, 0..1; below 0 or at 0 the view is the room at rest. */
  progress: number;
  focusDistance: number;
  diveLog: number;
}

/** Zoom progress over which the room dissolves into the outdoors. */
const DISSOLVE_SPAN = [0.08, 0.34] as const;
/** The film, flakes and vignette clear as the window nears: behind it waits the clear, warm room. */
const CLEARING_SPAN = [0.8, 0.95] as const;

/**
 * Renders the scene in its surroundings: the night room, the winter outdoors, or a dissolve of both.
 * The dissolve first draws the walls alone (a few meshes), then everything else once over them.
 * Takes the place of three's RenderPass.
 */
export class WinterScenePass extends Pass {
  private readonly winterTarget = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4, depthTexture: new DepthTexture(1, 1) });
  private readonly roomTarget = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4 });
  private readonly air = createShaderPassMaterial(WINTER_AIR_SHADER, {
    winterView: { value: null }, winterDepth: { value: null },
    projectionInverse: { value: null }, cameraWorld: { value: null },
    airStrength: { value: 0 }, time: { value: 0 },
    focusDistance: { value: 1 }, diveLog: { value: 0 }, cameraYaw: { value: 0 }, pixelAngle: { value: 0.001 },
  });
  private readonly quad = new FullScreenQuad(this.air);
  private time = 0;

  constructor(
    private readonly scene: Scene,
    private readonly viewCamera: PerspectiveCamera,
    private readonly readViewState: () => WinterViewState,
    private readonly outdoors: WinterOutdoors,
    private readonly lightScene: (daylight: number) => void,
  ) {
    super();
    this.needsSwap = false;
    this.air.uniforms.winterView!.value = this.winterTarget.texture;
    this.air.uniforms.winterDepth!.value = this.winterTarget.depthTexture;
  }

  override setSize(width: number, height: number): void {
    this.winterTarget.setSize(width, height);
    this.roomTarget.setSize(width, height);
  }

  override render(renderer: WebGLRenderer, _writeBuffer: WebGLRenderTarget, readBuffer: WebGLRenderTarget, delta: number): void {
    this.time += delta;
    this.drawView(renderer, readBuffer, this.readViewState());
  }

  /** Draws one dissolving frame before anyone scrolls, so shaders and the panorama are ready on the GPU. */
  preloadWinterView(renderer: WebGLRenderer): void {
    const scrap = new WebGLRenderTarget(1, 1);
    this.drawView(renderer, scrap, { ...this.readViewState(), progress: (DISSOLVE_SPAN[0] + DISSOLVE_SPAN[1]) / 2 });
    // Reading a pixel back waits for the GPU: the load spinner covers it, the first scroll would not.
    renderer.readRenderTargetPixels(scrap, 0, 0, 1, 1, new Uint8Array(4));
    renderer.setRenderTarget(null);
    scrap.dispose();
  }

  private drawView(renderer: WebGLRenderer, output: WebGLRenderTarget, state: WinterViewState): void {
    const dissolve = MathUtils.smoothstep(state.progress, ...DISSOLVE_SPAN);
    if (dissolve === 0) {
      this.drawScene(renderer, output);
      return;
    }
    const { layers } = this.viewCamera;
    const roomMask = layers.mask;
    if (dissolve < 1) {
      layers.set(ROOM_LAYER);
      this.drawScene(renderer, this.roomTarget);
    }
    layers.set(0);
    layers.enable(OUTDOORS_LAYER);
    this.outdoors.dissolveFromRoom(dissolve, this.roomTarget.texture, this.winterTarget.width, this.winterTarget.height);
    this.lightScene(dissolve);
    this.drawScene(renderer, this.winterTarget);
    this.lightScene(0);
    layers.mask = roomMask;

    this.updateAir(state, dissolve);
    renderer.setRenderTarget(output);
    this.quad.render(renderer);
  }

  private drawScene(renderer: WebGLRenderer, target: WebGLRenderTarget): void {
    const previousAutoClear = renderer.autoClear;
    renderer.autoClear = true;
    renderer.setRenderTarget(target);
    renderer.render(this.scene, this.viewCamera);
    renderer.autoClear = previousAutoClear;
  }

  private updateAir(state: WinterViewState, dissolve: number): void {
    const { uniforms } = this.air;
    const camera = this.viewCamera;
    const forward = camera.matrixWorld.elements;
    uniforms.projectionInverse!.value = camera.projectionMatrixInverse;
    uniforms.cameraWorld!.value = camera.matrixWorld;
    uniforms.airStrength!.value = dissolve * (1 - MathUtils.smoothstep(state.progress, ...CLEARING_SPAN));
    uniforms.time!.value = this.time;
    uniforms.focusDistance!.value = state.focusDistance;
    uniforms.diveLog!.value = state.diveLog;
    uniforms.cameraYaw!.value = Math.atan2(-forward[8]!, forward[10]!);
    uniforms.pixelAngle!.value = (2 * Math.tan(MathUtils.degToRad(camera.fov / 2))) / this.winterTarget.height;
  }

  override dispose(): void {
    this.winterTarget.dispose();
    this.roomTarget.dispose();
    this.air.dispose();
    this.quad.dispose();
  }
}
