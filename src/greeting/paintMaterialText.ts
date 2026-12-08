import { computeSignedDistanceField } from './computeSignedDistanceField';
import { MATERIAL_TEXT_FRAGMENT_SHADER, MATERIAL_TEXT_VERTEX_SHADER } from './materialTextShader';
import { readSceneLightingForText, type SceneLighting } from './sceneLightingForText';

/**
 * Draws an element's text as shaded relief (gold or wood) into a canvas inside it.
 * The element keeps its font, size and line height; its own text stays for screen readers.
 * One shared WebGL2 context shades every block once, then copies the result into a 2D canvas:
 * nothing re-renders per frame. Each block's distance field is cached, so re-lighting after the
 * camera moves only re-runs the shader (a few ms).
 */

export type TextMaterial = 'gold' | 'wood';

interface MaterialLook {
  kind: number;
  color: [number, number, number];
  /** thicknessMm, rollMm, puff, edgeSoftMm (from material_type.html's layer profiles). */
  shape: [number, number, number, number];
  sheen: number;
}

const MATERIAL_LOOKS: Record<TextMaterial, MaterialLook> = {
  // Gold F0 #ffc356.
  gold: { kind: 0, color: [1, 0.765, 0.337], shape: [1.8, 0.8, 0.04, 0.05], sheen: 0 },
  // Walnut #5e3d2a.
  wood: { kind: 1, color: [0.369, 0.239, 0.165], shape: [2.4, 1.1, 0.06, 0.08], sheen: 0.3 },
};

/** The shader's millimetres: a capital letter is 60 mm tall, whatever its size on screen. */
const REFERENCE_CAP_MM = 60;
const CAP_HEIGHT_RATIO = 0.7;
/** Space around the text for the bevel and the CSS shadows. */
const PADDING_PX = 6;
/** Light from the upper left, like the room's key light. */
const TO_LIGHT: [number, number] = [-0.6, -0.8];

interface ShaderRenderer {
  canvas: HTMLCanvasElement;
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  texture: WebGLTexture;
  sceneTexture: WebGLTexture;
  uploadedSnapshot: HTMLCanvasElement | null;
}

interface CachedField {
  key: string;
  field: Float32Array;
  width: number;
  height: number;
  cssHeight: number;
}

const fieldCache = new WeakMap<HTMLElement, CachedField>();

let renderer: ShaderRenderer | null | undefined;

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)!;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) ?? 'shader compile failed');
  return shader;
}

function createShaderRenderer(): ShaderRenderer | null {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl2', { antialias: false, premultipliedAlpha: true, preserveDrawingBuffer: true });
  if (!gl) return null;
  const program = gl.createProgram()!;
  gl.attachShader(program, compileShader(gl, gl.VERTEX_SHADER, MATERIAL_TEXT_VERTEX_SHADER));
  gl.attachShader(program, compileShader(gl, gl.FRAGMENT_SHADER, MATERIAL_TEXT_FRAGMENT_SHADER));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'link failed');
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, 'aPos');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  const texture = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const sceneTexture = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, sceneTexture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return { canvas, gl, program, texture, sceneTexture, uploadedSnapshot: null };
}

function getShaderRenderer(): ShaderRenderer | null {
  if (renderer === undefined) renderer = createShaderRenderer();
  return renderer;
}

/** Greedy word wrap that keeps the author's line breaks. */
function wrapTextIntoLines(context: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word;
      if (line && context.measureText(candidate).width > maxWidth) {
        lines.push(line);
        line = word;
      } else {
        line = candidate;
      }
    }
    lines.push(line);
  }
  return lines;
}

function uploadSceneSnapshot(shader: ShaderRenderer, lighting: SceneLighting | null): void {
  if (!lighting || lighting.snapshot === shader.uploadedSnapshot) return;
  const { gl } = shader;
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, shader.sceneTexture);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, lighting.snapshot);
  gl.generateMipmap(gl.TEXTURE_2D);
  shader.uploadedSnapshot = lighting.snapshot;
}

interface BlockPlacement {
  /** Block top-left in the window, device px. */
  originX: number;
  originY: number;
  dpr: number;
}

function shadeSignedDistanceField(shader: ShaderRenderer, cached: CachedField, look: MaterialLook, pxPerMm: number, grainPxPerMm: number, placement: BlockPlacement): void {
  const { field, width, height } = cached;
  const { gl, canvas, program, texture } = shader;
  canvas.width = width;
  canvas.height = height;
  gl.viewport(0, 0, width, height);
  gl.useProgram(program);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, width, height, 0, gl.RED, gl.FLOAT, field);
  const uniform = (name: string): WebGLUniformLocation | null => gl.getUniformLocation(program, name);
  gl.uniform1i(uniform('uSdf'), 0);
  gl.uniform2f(uniform('uResolution'), width, height);
  gl.uniform1f(uniform('uK'), pxPerMm);
  gl.uniform1f(uniform('uGrainK'), grainPxPerMm);
  gl.uniform1i(uniform('uKind'), look.kind);
  gl.uniform3f(uniform('uColor'), ...look.color);
  gl.uniform4f(uniform('uShape'), ...look.shape);
  gl.uniform1f(uniform('uSheen'), look.sheen);
  const { dpr, originX, originY } = placement;
  const lighting = readSceneLightingForText();
  uploadSceneSnapshot(shader, lighting);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, shader.sceneTexture);
  gl.uniform1i(uniform('uScene'), 1);
  gl.uniform1i(uniform('uHasScene'), lighting ? 1 : 0);
  gl.uniform2f(uniform('uBlockOrigin'), originX, originY);
  gl.uniform2f(uniform('uViewport'), window.innerWidth * dpr, window.innerHeight * dpr);
  const lightX = (lighting?.lightScreen.x ?? 0) * dpr;
  const lightY = (lighting?.lightScreen.y ?? 0) * dpr;
  gl.uniform2f(uniform('uLightScreen'), lightX, lightY);
  // The studio fallback (and the studio fill under the room reflection) keys off the block's direction to the tree.
  const toLightX = lightX - (originX + width / 2);
  const toLightY = lightY - (originY + height / 2);
  const toLightLength = Math.hypot(toLightX, toLightY);
  if (lighting && toLightLength > 1) gl.uniform2f(uniform('uToLight'), toLightX / toLightLength, toLightY / toLightLength);
  else gl.uniform2f(uniform('uToLight'), ...TO_LIGHT);
  gl.uniform1f(uniform('uViewHeight'), window.innerHeight * dpr);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

/** Lays out the lines, rasterises the glyphs and turns them into a signed distance field (the slow part). */
function computeTextField(text: string, font: string, lineHeight: number, cssWidth: number, dpr: number, pxPerMm: number, key: string): CachedField {
  const measure = document.createElement('canvas').getContext('2d')!;
  measure.font = font;
  const lines = wrapTextIntoLines(measure, text, cssWidth - PADDING_PX * 2);
  const cssHeight = Math.ceil(lines.length * lineHeight + PADDING_PX * 2);
  const width = Math.round(cssWidth * dpr);
  const height = Math.round(cssHeight * dpr);
  const mask = document.createElement('canvas');
  mask.width = width;
  mask.height = height;
  const maskContext = mask.getContext('2d', { willReadFrequently: true })!;
  maskContext.scale(dpr, dpr);
  maskContext.font = font;
  maskContext.textAlign = 'center';
  maskContext.textBaseline = 'middle';
  maskContext.fillStyle = '#000';
  lines.forEach((line, i) => maskContext.fillText(line, cssWidth / 2, PADDING_PX + (i + 0.5) * lineHeight));
  const field = computeSignedDistanceField(maskContext.getImageData(0, 0, width, height).data, width, height, 0.9 * pxPerMm);
  return { key, field, width, height, cssHeight };
}

/** Paints `text` in `element`'s font as `material` relief. Returns false when WebGL2 is missing (plain text stays). */
export function paintMaterialText(element: HTMLElement, text: string, material: TextMaterial): boolean {
  const shader = getShaderRenderer();
  if (!shader) return false;
  const style = getComputedStyle(element);
  const fontSize = parseFloat(style.fontSize);
  const lineHeight = parseFloat(style.lineHeight) || fontSize * 1.3;
  const font = `${style.fontStyle} ${style.fontWeight} ${fontSize}px ${style.fontFamily}`;
  const cssWidth = element.clientWidth;
  if (!text.trim() || cssWidth <= 0) return true;

  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const pxPerMm = (fontSize * CAP_HEIGHT_RATIO * dpr) / REFERENCE_CAP_MM;
  // Grain finer than ~1.3 px per mm aliases into noise on small text.
  const grainPxPerMm = Math.max(pxPerMm, 1.3 * dpr);
  const key = `${font}|${lineHeight}|${cssWidth}|${dpr}|${text}`;
  let cached = fieldCache.get(element);
  if (cached?.key !== key) {
    cached = computeTextField(text, font, lineHeight, cssWidth, dpr, pxPerMm, key);
    fieldCache.set(element, cached);
  }
  const { width, height, cssHeight } = cached;

  let output = element.querySelector<HTMLCanvasElement>('canvas.material-text');
  if (!output) {
    output = document.createElement('canvas');
    output.className = 'material-text';
    output.setAttribute('aria-hidden', 'true');
    element.appendChild(output);
  }
  output.width = width;
  output.height = height;
  output.style.width = `${cssWidth}px`;
  output.style.height = `${cssHeight}px`;
  const rect = output.getBoundingClientRect();
  shadeSignedDistanceField(shader, cached, MATERIAL_LOOKS[material], pxPerMm, grainPxPerMm, { originX: rect.left * dpr, originY: rect.top * dpr, dpr });
  const outputContext = output.getContext('2d')!;
  outputContext.clearRect(0, 0, width, height);
  outputContext.drawImage(shader.canvas, 0, 0);
  return true;
}
