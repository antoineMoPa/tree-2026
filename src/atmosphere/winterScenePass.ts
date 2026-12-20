import {
  DepthTexture, HalfFloatType, MathUtils, WebGLRenderTarget, type PerspectiveCamera, type Scene, type ShaderMaterial, type WebGLRenderer,
} from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { createShaderPassMaterial } from '../fireplace/core/gpu-pass';
import type { WinterOutdoors } from './buildWinterOutdoors';
import { DISSOLVING_WALLS_LAYER, OUTDOORS_LAYER } from './sceneLayers';
import { WINTER_AIR_SHADER } from './winterAirShader';

/** Where the view stands in the zoom, read before each render. */
export interface WinterViewState {
  /** Progress toward the window ahead, 0..1; below 0 or at 0 the view is the room at rest. */
  progress: number;
  focusDistance: number;
  diveLog: number;
}

/** Zoom progress over which the room dissolves into the outdoors. */
const DISSOLVE_SPAN = [0.05, 0.29] as const;
/** The film, flakes and vignette clear as the window nears: behind it waits the clear, warm room. */
const CLEARING_SPAN = [0.8, 0.95] as const;

/** While the camera climbs over the grove, the mountains sink: close to the home, their peaks stand a quarter below the frame's top. */
const MOUNTAIN_DROP_SPAN = [0.33, 0.54] as const;
const MOUNTAIN_DROP = MathUtils.degToRad(7);

const COPY_SHADER = /* glsl */ `
varying vec2 vUv;
uniform sampler2D view;
void main() {
  gl_FragColor = texture2D(view, vUv);
}`;

/**
 * Renders the scene in its surroundings: the night room, the winter outdoors, or a dissolve of both.
 * The scene is drawn once, into the only antialiased buffer; what follows works on its resolved image.
 * Takes the place of three's RenderPass.
 */
export class WinterScenePass extends Pass {
  private readonly sceneTarget = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4, depthTexture: new DepthTexture(1, 1) });
  private readonly copy = createShaderPassMaterial(COPY_SHADER, { view: { value: null } });
  private readonly air = createShaderPassMaterial(WINTER_AIR_SHADER, {
    winterView: { value: null }, winterDepth: { value: null },
    projectionInverse: { value: null }, cameraWorld: { value: null },
    airStrength: { value: 0 }, time: { value: 0 },
    focusDistance: { value: 1 }, diveLog: { value: 0 }, cameraYaw: { value: 0 }, pixelAngle: { value: 0.001 },
  });
  private readonly quad = new FullScreenQuad();
  private time = 0;

  constructor(
    private readonly scene: Scene,
    private readonly viewCamera: PerspectiveCamera,
    private readonly readViewState: () => WinterViewState,
    private readonly outdoors: WinterOutdoors,
    /** Sets the scene for a point of the dive; (0, 0) is the room at rest, as seen through windows. */
    private readonly followDive: (daylight: number, progress: number) => void,
    private readonly fadeWalls: (opacity: number) => void,
    /** The room never dissolves: the dive to the window happens indoors. */
    private readonly staysIndoors: boolean,
  ) {
    super();
    this.needsSwap = false;
    this.copy.uniforms.view!.value = this.sceneTarget.texture;
    this.air.uniforms.winterView!.value = this.sceneTarget.texture;
    this.air.uniforms.winterDepth!.value = this.sceneTarget.depthTexture;
  }

  override setSize(width: number, height: number): void {
    this.sceneTarget.setSize(width, height);
  }

  override render(renderer: WebGLRenderer, _writeBuffer: WebGLRenderTarget, readBuffer: WebGLRenderTarget, delta: number): void {
    this.time += delta;
    this.drawView(renderer, readBuffer, this.readViewState());
  }

  /** Draws one dissolving frame before anyone scrolls, so shaders and the panorama are ready on the GPU. */
  preloadWinterView(renderer: WebGLRenderer): void {
    if (this.staysIndoors) return;
    const scrap = new WebGLRenderTarget(1, 1);
    this.drawView(renderer, scrap, { ...this.readViewState(), progress: (DISSOLVE_SPAN[0] + DISSOLVE_SPAN[1]) / 2 });
    // Reading a pixel back waits for the GPU: the load spinner covers it, the first scroll would not.
    renderer.readRenderTargetPixels(scrap, 0, 0, 1, 1, new Uint8Array(4));
    renderer.setRenderTarget(null);
    scrap.dispose();
  }

  private drawView(renderer: WebGLRenderer, output: WebGLRenderTarget, state: WinterViewState): void {
    const dissolve = this.staysIndoors ? 0 : MathUtils.smoothstep(state.progress, ...DISSOLVE_SPAN);
    this.sceneTarget.resolveDepthBuffer = dissolve > 0; // only the air reads it
    if (dissolve === 0) {
      this.drawScene(renderer);
      this.drawQuad(renderer, this.copy, output);
      return;
    }
    const { layers } = this.viewCamera;
    const roomMask = layers.mask;
    layers.set(0);
    layers.enable(OUTDOORS_LAYER);
    if (dissolve < 1) layers.enable(DISSOLVING_WALLS_LAYER);
    this.fadeWalls(1 - dissolve);
    this.outdoors.fadeSnowfield(dissolve);
    this.outdoors.lowerMountains(MOUNTAIN_DROP * MathUtils.smootherstep(state.progress, ...MOUNTAIN_DROP_SPAN));
    this.followDive(dissolve, state.progress);
    this.drawScene(renderer);
    this.followDive(0, 0);
    layers.mask = roomMask;

    this.updateAir(state, dissolve);
    this.drawQuad(renderer, this.air, output);
  }

  private drawQuad(renderer: WebGLRenderer, material: ShaderMaterial, output: WebGLRenderTarget): void {
    this.quad.material = material;
    renderer.setRenderTarget(output);
    this.quad.render(renderer);
  }

  private drawScene(renderer: WebGLRenderer): void {
    const previousAutoClear = renderer.autoClear;
    renderer.autoClear = true;
    renderer.setRenderTarget(this.sceneTarget);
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
    uniforms.pixelAngle!.value = (2 * Math.tan(MathUtils.degToRad(camera.fov / 2))) / this.sceneTarget.height;
  }

  override dispose(): void {
    this.sceneTarget.dispose();
    this.copy.dispose();
    this.air.dispose();
    this.quad.dispose();
  }
}
