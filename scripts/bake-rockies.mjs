// Paints the distant Rockies behind the winter view into src/atmosphere/rockies.webp.
// Run it only to change the mountains: node scripts/bake-rockies.mjs [out.webp]
// A heightmap of ridges, then a panorama ray-marched through it. Lengths are in km, viewer at 0.
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { PANORAMA_BOUNDS_GLSL, PANORAMA_DROP, WINTER_SKY_GLSL } from '../src/atmosphere/winterSky.ts';

const WIDTH = 5120;
const HEIGHT = 768;
const SUPERSAMPLING = 2;
const MAP_SIZE = 4096;
/** The heightmap covers this many km on each side of the viewer. */
const MAP_REACH = 36;

const NOISE = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
vec2 hashGradient(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy) * 2.0 - 1.0;
}
/** Gradient noise, about -1..1. */
float gradientNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return 1.4 * mix(
    mix(dot(hashGradient(i), f), dot(hashGradient(i + vec2(1, 0)), f - vec2(1, 0)), u.x),
    mix(dot(hashGradient(i + vec2(0, 1)), f - vec2(0, 1)), dot(hashGradient(i + vec2(1, 1)), f - vec2(1, 1)), u.x), u.y);
}
float fractalNoise(vec2 p) {
  return 0.5 * gradientNoise(p) + 0.25 * gradientNoise(p * 2.03 + 7.1) + 0.125 * gradientNoise(p * 4.1 + 3.7) + 0.0625 * gradientNoise(p * 8.2 + 1.9);
}
`;

const HEIGHTMAP_SHADER = `${NOISE}
void main() {
  vec2 p = (vUv * 2.0 - 1.0) * ${MAP_REACH}.0;
  float reach = length(p);
  // Long parallel ranges, like the Front Ranges: ridges stretched one way, bent a little.
  vec2 q = mat2(0.82, -0.57, 0.57, 0.82) * p * vec2(0.2, 0.13);
  q += 0.45 * vec2(fractalNoise(p * 0.11 + 3.0), fractalNoise(p * 0.11 + 17.0));
  float ridges = 0.0, amplitude = 0.55, carry = 1.0;
  for (int i = 0; i < 11; i++) {
    float ridge = 1.0 - abs(gradientNoise(q));
    ridge *= ridge;
    // Detail grows on ridges and leaves the valleys smooth.
    ridges += ridge * amplitude * carry;
    carry = clamp(ridge * 1.8, 0.0, 1.0);
    amplitude *= 0.5;
    q = mat2(0.8, 0.6, -0.6, 0.8) * q * 2.07 + 4.3;
  }
  float range = smoothstep(7.0, 14.5, reach + 2.2 * fractalNoise(p * 0.13 + 31.0));
  float massif = 0.72 + 0.55 * fractalNoise(p * 0.09 + 50.0) + 0.012 * reach;
  float foothills = 0.28 * smoothstep(4.5, 9.0, reach) * (0.7 + fractalNoise(p * 0.45 + 8.0));
  float height = foothills + range * massif * 3.5 * pow(ridges, 1.75);
  outColor = vec4(height, 0.0, 0.0, 1.0);
}`;

const PANORAMA_SHADER = `${NOISE}
${WINTER_SKY_GLSL}
${PANORAMA_BOUNDS_GLSL}
uniform sampler2D heightmap;
const vec3 SUN = normalize(vec3(-0.86, 0.46, 0.2));

float readHeight(vec2 p) {
  return texture(heightmap, p / ${MAP_REACH * 2}.0 + 0.5).r;
}
vec3 measureNormal(vec2 p, float e) {
  return normalize(vec3(readHeight(p - vec2(e, 0)) - readHeight(p + vec2(e, 0)), 2.0 * e, readHeight(p - vec2(0, e)) - readHeight(p + vec2(0, e))));
}
float measureSunlight(vec3 p) {
  float light = 1.0, travel = 0.08;
  for (int i = 0; i < 22; i++) {
    vec3 q = p + SUN * travel;
    float clearance = q.y - readHeight(q.xz);
    light = min(light, 0.5 + 9.0 * clearance / travel);
    travel += clamp(clearance * 0.8, 0.06, 0.6);
  }
  return smoothstep(0.0, 1.0, light);
}
vec3 shadeMountain(vec3 p, float reach) {
  // The map gives the form; noise finer than its texels gives the faces their broken rock.
  vec3 n = normalize(measureNormal(p.xz, 0.03) + 0.16 * vec3(fractalNoise(p.xz * 14.0), 0.0, fractalNoise(p.xz * 14.0 + 40.0)));
  vec3 broad = measureNormal(p.xz, 0.14);
  float grain = fractalNoise(p.xz * 5.0 + 9.0) + 0.7 * fractalNoise(p.xz * 21.0 + p.y * 11.0);
  // Tilted limestone beds: snow lies on their ledges and leaves the cliffs between them bare.
  float tilt = p.y + 0.13 * p.x - 0.08 * p.z + 0.05 * fractalNoise(p.xz * 3.0);
  float beds = 0.6 * gradientNoise(vec2(tilt * 17.0, 3.0)) + 0.4 * gradientNoise(vec2(tilt * 47.0, 9.0)) + 0.25 * fractalNoise(vec2(dot(p.xz, vec2(0.7, 0.7)) * 8.0, tilt * 30.0));
  // Gullies: streaks down the steep faces, where snow collects.
  float gullies = 1.0 - abs(gradientNoise(p.xz * 6.5 + 0.8 * vec2(fractalNoise(p.xz * 3.0)))) * 1.6;
  float hold = mix(n.y, broad.y, 0.3) + 0.2 * grain + 0.34 * max(0.0, beds) + 0.13 * max(0.0, gullies) - 0.08;
  float snow = smoothstep(0.55, 0.66, hold);
  vec3 rock = mix(vec3(0.05, 0.065, 0.095), vec3(0.25, 0.265, 0.29), clamp(0.42 + 0.75 * beds + 0.3 * grain, 0.0, 1.0));
  vec3 ground = mix(rock, vec3(0.84, 0.88, 0.94), snow);
  // Dusted forest up to the tree line.
  float treeLine = 0.62 + 0.22 * fractalNoise(p.xz * 0.7 + 5.0);
  float forest = (1.0 - smoothstep(treeLine - 0.14, treeLine + 0.1, p.y + 0.12 * grain)) * smoothstep(0.55, 0.8, broad.y);
  float stands = smoothstep(-0.25, 0.2, fractalNoise(p.xz * 5.0) + 0.5 * gradientNoise(p.xz * 38.0));
  ground = mix(ground, vec3(0.075, 0.115, 0.13), forest * stands * 0.85);

  float sun = max(0.0, dot(n, SUN)) * measureSunlight(p);
  vec3 light = vec3(1.0, 0.92, 0.82) * sun * 1.15 + vec3(0.36, 0.47, 0.66) * (0.55 + 0.45 * broad.y);
  return ground * light;
}
/** The mountains' feet: rolling hills, each paler than the one behind, sinking into mist. */
vec3 settleIntoMist(vec3 color, float azimuth, float elevation) {
  for (int i = 0; i < 4; i++) {
    float layer = float(i);
    float roll = fractalNoise(vec2(azimuth * (3.0 + 1.6 * layer) + layer * 13.0, layer)) + 0.16 * fractalNoise(vec2(azimuth * 34.0, layer * 5.0));
    float crest = 0.078 - 0.016 * layer + 0.05 * roll;
    float below = crest - elevation;
    float inside = smoothstep(-0.002 - 0.002 * layer, 0.005 + 0.004 * layer, below);
    vec3 slope = mix(HAZE_COLOR, vec3(0.60, 0.71, 0.84), exp(-max(below, 0.0) / 0.014) * (0.85 - 0.16 * layer));
    color = mix(color, slope, inside * (0.55 + 0.1 * layer));
  }
  float wisps = 0.016 * fractalNoise(vec2(azimuth * 16.0, elevation * 45.0)) + 0.02 * fractalNoise(vec2(azimuth * 4.0, 7.0));
  return mix(HAZE_COLOR, color, smoothstep(0.004, 0.075, elevation + wisps));
}
void main() {
  float azimuth = mix(PANORAMA_AZIMUTH.x, PANORAMA_AZIMUTH.y, vUv.x);
  float elevation = mix(PANORAMA_ELEVATION.x, PANORAMA_ELEVATION.y, vUv.y) + ${PANORAMA_DROP};
  vec2 heading = vec2(sin(azimuth), -cos(azimuth));
  float climb = tan(elevation);
  vec3 sky = paintWinterSky(elevation);
  // Thin high cloud.
  float cloud = smoothstep(0.05, 0.5, fractalNoise(vec2(azimuth * 3.0, elevation * 17.0) + 0.6 * fractalNoise(vec2(azimuth * 5.0, elevation * 22.0))));
  sky = mix(sky, vec3(0.86, 0.91, 0.96), cloud * 0.45);

  float reach = 4.0, previous = 4.0;
  bool hit = false;
  for (int i = 0; i < 2400; i++) {
    float clearance = 0.02 + climb * reach - readHeight(heading * reach);
    if (clearance < 0.0) { hit = true; break; }
    previous = reach;
    reach += clamp(clearance * 0.12, 0.0025 + 0.0002 * reach, 0.5);
    if (reach > ${MAP_REACH - 1}.0) break;
  }
  vec3 color = sky;
  if (hit) {
    for (int i = 0; i < 7; i++) {
      float middle = 0.5 * (previous + reach);
      if (0.02 + climb * middle < readHeight(heading * middle)) reach = middle; else previous = middle;
    }
    vec3 p = vec3(heading.x * reach, readHeight(heading * reach), heading.y * reach);
    color = shadeMountain(p, reach);
    // Air: bluer with distance, whiter down in the valleys.
    float air = 1.0 - exp(-reach * 0.018);
    color = mix(color, mix(HAZE_COLOR, vec3(0.5, 0.66, 0.86), 0.45), air);
    float valley = exp(-max(0.0, p.y) / 0.34) * smoothstep(4.0, 12.0, reach);
    color = mix(color, HAZE_COLOR, clamp(valley, 0.0, 1.0));
  }
  color = settleIntoMist(color, azimuth, elevation);
  outColor = vec4(mix(1.055 * pow(clamp(color, 0.0, 1.0), vec3(1.0 / 2.4)) - 0.055, color * 12.92, lessThan(color, vec3(0.0031308))), 1.0);
}`;

/** Runs in the browser: draws the panorama tile by tile, so no single draw holds the GPU for long. */
function paintPanorama({ heightmapShader, panoramaShader, width, height, supersampling, mapSize }) {
  const TILE = 256;
  const glCanvas = document.createElement('canvas');
  glCanvas.width = glCanvas.height = TILE * supersampling;
  const gl = glCanvas.getContext('webgl2', { preserveDrawingBuffer: true });
  if (!gl.getExtension('EXT_color_buffer_float') || !gl.getExtension('OES_texture_float_linear')) throw new Error('Float textures unavailable');
  const compileProgram = (fragment) => {
    const program = gl.createProgram();
    const vertex = `#version 300 es
      uniform vec4 region; out vec2 vUv;
      void main() { vec2 p = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0; vUv = region.xy + p * region.zw; gl_Position = vec4(p * 2.0 - 1.0, 0, 1); }`;
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    gl.useProgram(program);
    return (x, y, w, h) => {
      gl.uniform4f(gl.getUniformLocation(program, 'region'), x, y, w, h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.finish();
    };
  };
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, mapSize, mapSize, 0, gl.RED, gl.FLOAT, null);
  for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, filter, gl.LINEAR);
  gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, gl.getParameter(gl.TEXTURE_BINDING_2D), 0);
  gl.viewport(0, 0, mapSize, mapSize);
  compileProgram(heightmapShader)(0, 0, 1, 1);

  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, glCanvas.width, glCanvas.height);
  const drawRegion = compileProgram(panoramaShader);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  context.imageSmoothingQuality = 'high';
  for (let y = 0; y < height; y += TILE) {
    for (let x = 0; x < width; x += TILE) {
      drawRegion(x / width, 1 - (y + TILE) / height, TILE / width, TILE / height);
      context.drawImage(glCanvas, x, y, TILE, TILE);
    }
  }
  return canvas.toDataURL('image/webp', 0.86);
}

const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage();
  const dataUrl = await page.evaluate(paintPanorama, {
    heightmapShader: HEIGHTMAP_SHADER, panoramaShader: PANORAMA_SHADER, width: WIDTH, height: HEIGHT, supersampling: SUPERSAMPLING, mapSize: MAP_SIZE,
  });
  const image = Buffer.from(dataUrl.split(',')[1], 'base64');
  const out = process.argv[2] ?? new URL('../src/atmosphere/rockies.webp', import.meta.url).pathname;
  writeFileSync(out, image);
  console.log('wrote', out, (image.length / 1024).toFixed(0), 'KiB');
} finally {
  await browser.close();
}
