import {
  Color, HalfFloatType, Mesh, PerspectiveCamera, Plane, PlaneGeometry, ShaderMaterial, Vector2, Vector3, Vector4,
  WebGLRenderTarget, type Object3D, type Scene, type Texture, type WebGLRenderer,
} from 'three';

/**
 * A quad in the open window that shows another render of the scene. That render uses the same screen
 * pixels (it samples at gl_FragCoord), so whatever camera drew it, the quad reads as a hole into it.
 */

export interface ScreenRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WindowPortal {
  mesh: Mesh;
  /** Pixels of the drawing buffer the window covers from `camera`, clipped to `within`; null when hidden. */
  measureWindowOnScreen(camera: PerspectiveCamera, within: ScreenRect): ScreenRect | null;
  /** True when the window's opening fills the whole view of `camera`. */
  isViewFilledByWindow(camera: PerspectiveCamera): boolean;
  /** Draws `camera`'s view into the portal's target number `slot` (0 or 1), only inside `rect`. */
  renderViewIntoSlot(scene: Scene, camera: PerspectiveCamera, slot: number, rect: ScreenRect): Texture;
  /**
   * What the window shows in the next render: a view texture, or its warm glow when null.
   * `lampGlow` (0..1) opens up the dim room behind it, as lit windows look from daylight.
   */
  showInWindow(view: Texture | null, lampGlow?: number): void;
  /** Follows the drawing buffer size. */
  resize(): void;
}

const vertexShader = /* glsl */ `
void main() {
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const fragmentShader = /* glsl */ `
uniform sampler2D view;
uniform vec2 viewSize;
uniform bool hasView;
uniform vec3 glow;
uniform float lampGlow;
void main() {
  vec3 room = hasView ? texture2D(view, gl_FragCoord.xy / viewSize).rgb : glow;
  // Lifts shadows a lot and flames hardly, so the fire doesn't flood the bloom.
  vec3 lifted = room * 4.5 + vec3(0.06, 0.026, 0.008);
  lifted = 1.5 * lifted / (1.5 + lifted);
  gl_FragColor = vec4(mix(room, max(room, lifted), lampGlow), 1.0);
}`;

/**
 * Moves `camera`'s near plane onto `plane` (Lengyel's oblique frustum), so nothing on the viewer's side
 * of the window gets drawn. `plane`'s normal points toward what stays.
 */
export function clipCameraNearPlaneToPlane(camera: PerspectiveCamera, plane: Plane): void {
  const local = plane.clone().applyMatrix4(camera.matrixWorldInverse);
  const clip = new Vector4(local.normal.x, local.normal.y, local.normal.z, local.constant);
  const e = camera.projectionMatrix.elements;
  const corner = new Vector4((Math.sign(clip.x) + e[8]!) / e[0]!, (Math.sign(clip.y) + e[9]!) / e[5]!, -1, (1 + e[10]!) / e[14]!);
  clip.multiplyScalar(2 / clip.dot(corner));
  e[2] = clip.x;
  e[6] = clip.y;
  e[10] = clip.z + 1;
  e[14] = clip.w;
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}

function intersectScreenRects(a: ScreenRect, b: ScreenRect): ScreenRect | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const top = Math.min(a.y + a.height, b.y + b.height);
  return right - x >= 1 && top - y >= 1 ? { x, y, width: right - x, height: top - y } : null;
}

export function createWindowPortal(
  renderer: WebGLRenderer,
  anchor: Object3D,
  size: { width: number; height: number; clearHalfWidth: number; clearHalfHeight: number },
  glowColor: Color,
): WindowPortal {
  const bufferSize = renderer.getDrawingBufferSize(new Vector2());
  const material = new ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      view: { value: null },
      viewSize: { value: bufferSize.clone() },
      hasView: { value: false },
      glow: { value: glowColor },
      lampGlow: { value: 0 },
    },
  });
  const mesh = new Mesh(new PlaneGeometry(size.width, size.height), material);
  mesh.name = 'window-portal';
  anchor.add(mesh);

  const targets = [0, 1].map(() => new WebGLRenderTarget(bufferSize.x, bufferSize.y, { type: HalfFloatType, samples: 4 }));
  // The clear opening's corners, in the anchor's frame.
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => new Vector3(sx! * size.clearHalfWidth, sy! * size.clearHalfHeight, 0));
  const projected = corners.map(() => new Vector4());

  /** The opening's corners in clip space; false if any lies behind the camera. */
  const projectOpening = (camera: PerspectiveCamera): boolean => {
    anchor.updateWorldMatrix(true, false);
    camera.updateMatrixWorld();
    let inFront = true;
    corners.forEach((corner, i) => {
      const p = projected[i]!.set(corner.x, corner.y, corner.z, 1).applyMatrix4(anchor.matrixWorld);
      p.applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
      if (p.w <= 0) inFront = false;
      else p.divideScalar(p.w);
    });
    return inFront;
  };

  return {
    mesh,
    measureWindowOnScreen(camera, within) {
      if (!projectOpening(camera)) return within; // the window straddles the camera: assume it may fill the view
      const xs = projected.map((p) => ((p.x + 1) / 2) * bufferSize.x);
      const ys = projected.map((p) => ((p.y + 1) / 2) * bufferSize.y);
      const x = Math.floor(Math.min(...xs)) - 1;
      const y = Math.floor(Math.min(...ys)) - 1;
      const rect = { x, y, width: Math.ceil(Math.max(...xs)) + 1 - x, height: Math.ceil(Math.max(...ys)) + 1 - y };
      return intersectScreenRects(rect, within);
    },
    isViewFilledByWindow(camera) {
      if (!projectOpening(camera)) return false;
      // The opening is convex: the view is filled when all four screen corners sit inside it.
      const contains = (x: number, y: number): boolean => {
        let sign = 0;
        for (let i = 0; i < 4; i++) {
          const a = projected[i]!;
          const b = projected[(i + 1) % 4]!;
          const cross = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
          if (sign === 0) sign = Math.sign(cross);
          else if (Math.sign(cross) !== sign) return false;
        }
        return true;
      };
      return contains(-1, -1) && contains(1, -1) && contains(1, 1) && contains(-1, 1);
    },
    renderViewIntoSlot(scene, camera, slot, rect) {
      const target = targets[slot]!;
      target.scissor.set(rect.x, rect.y, rect.width, rect.height);
      target.scissorTest = true;
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      return target.texture;
    },
    showInWindow(view, lampGlow = 0) {
      material.uniforms.lampGlow!.value = lampGlow;
      material.uniforms.view!.value = view;
      material.uniforms.hasView!.value = view !== null;
    },
    resize() {
      renderer.getDrawingBufferSize(bufferSize);
      material.uniforms.viewSize!.value.copy(bufferSize);
      for (const target of targets) target.setSize(bufferSize.x, bufferSize.y);
    },
  };
}
