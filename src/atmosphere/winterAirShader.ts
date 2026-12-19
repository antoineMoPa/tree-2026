import { WINTER_SKY_GLSL } from './winterSky';

/**
 * The air over the winter view, from its depth buffer: a white film that thickens with distance,
 * snowflakes at real depths (hidden behind nearer things) and a soft blue vignette.
 */
export const FLAKE_LAYERS = 6;

export const WINTER_AIR_SHADER = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D winterView;
uniform sampler2D winterDepth;
uniform mat4 projectionInverse;
uniform mat4 cameraWorld;
uniform float airStrength;
uniform float time;
/** Distance from the camera to the house (m): the film starts behind it, the flakes spread around it. */
uniform float focusDistance;
/** Natural log of how far the dive has magnified the view: moves the flakes toward the camera. */
uniform float diveLog;
uniform float cameraYaw;
uniform float pixelAngle;
${WINTER_SKY_GLSL}

float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float valueNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float measureMist(vec2 p) {
  return 0.6 * valueNoise(p) + 0.28 * valueNoise(p * 2.1 + 5.0) + 0.12 * valueNoise(p * 4.3 + 9.0);
}

const float NEAR_FLAKES = 0.22;
const float FLAKE_RANGE_LOG = 2.7; // layers span 0.22x to 3.3x the focus distance

/** Coverage of all flakes in front of viewDepth along this ray (ray.z = -1). */
float measureFlakes(vec2 ray, float viewDepth) {
  float covered = 0.0;
  for (int i = 0; i < ${FLAKE_LAYERS}; i++) {
    float travel = float(i) / ${FLAKE_LAYERS}.0 + diveLog / FLAKE_RANGE_LOG;
    float life = fract(travel);
    float seed = float(i) * 17.0 + mod(floor(travel), 64.0) * 7.0;
    // Life 0 is far, 1 is right at the lens.
    float spread = exp(FLAKE_RANGE_LOG * (1.0 - life));
    float depth = focusDistance * NEAR_FLAKES * spread;
    float cells = 2.4 * spread;
    vec2 p = (ray + vec2(cameraYaw, 0.0)) * cells;
    p += vec2(0.35 * sin(time * 0.35 + seed), time * (0.42 + 0.12 * hash(vec2(seed, 2.0))));
    p.x += 0.22 * sin(p.y * 1.3 + seed);
    vec2 cell = floor(p), f = fract(p);
    float pick = hash(cell + seed);
    vec2 center = 0.25 + 0.5 * vec2(hash(cell + seed + 3.1), hash(cell + seed + 8.7));
    float size = mix(0.018, 0.05, hash(cell + seed + 5.3));
    // Never smaller than about a pixel: fainter instead, so far flakes don't shimmer.
    float pixel = pixelAngle * cells;
    float drawn = max(size, 1.1 * pixel);
    float flake = smoothstep(drawn, drawn * 0.25, length(f - center)) * min(1.0, (size * size) / (drawn * drawn) * 1.6);
    float fade = smoothstep(0.0, 0.2, life) * (1.0 - smoothstep(0.8, 1.0, life));
    float visible = smoothstep(depth * 0.94, depth * 1.02, viewDepth);
    covered += (1.0 - covered) * flake * step(0.3, pick) * fade * visible * 0.85;
  }
  return covered;
}

const float SKY_DEPTH = 1e4;
float measureViewDepth(float depth) {
  if (depth >= 1.0) return SKY_DEPTH;
  vec4 viewPoint = projectionInverse * vec4(0.0, 0.0, depth * 2.0 - 1.0, 1.0);
  return -viewPoint.z / viewPoint.w;
}

/** The white film between the camera and a point viewDepth ahead along the ray. */
float measureFilm(vec2 ray, float viewDepth) {
  vec3 viewPoint = vec3(ray, -1.0) * viewDepth;
  vec3 world = (cameraWorld * vec4(viewPoint, 1.0)).xyz;
  float behind = max(0.0, length(viewPoint) - focusDistance * 0.95 - 0.08);
  float drift = measureMist(world.xz * 1.6 + vec2(time * 0.05, -time * 0.03));
  // Thicker close to the ground, in slow drifting banks.
  float density = 0.2 + 0.42 * exp(-max(0.0, world.y) / 0.16) * (0.35 + 1.3 * drift);
  return 1.0 - exp(-behind * density);
}

void main() {
  vec4 view = texture2D(winterView, vUv);
  vec3 color = view.rgb;
  // Dissolving walls mark their pixels with a negative alpha: the air treats them as the open sky behind.
  float wall = clamp(-view.a, 0.0, 1.0);
  vec4 farPoint = projectionInverse * vec4(vUv * 2.0 - 1.0, 0.0, 1.0);
  vec2 ray = farPoint.xy / -farPoint.z;
  float viewDepth = measureViewDepth(texture2D(winterDepth, vUv).r);
  // Averaged over the pixel's corners: one depth per pixel would speckle the needles against the sky.
  float film = 0.0;
  vec2 reach = 0.75 / vec2(textureSize(winterDepth, 0));
  vec4 corners = vec4(
    measureViewDepth(texture2D(winterDepth, vUv + reach * vec2(-1, -1)).r),
    measureViewDepth(texture2D(winterDepth, vUv + reach * vec2(-1, 1)).r),
    measureViewDepth(texture2D(winterDepth, vUv + reach * vec2(1, -1)).r),
    measureViewDepth(texture2D(winterDepth, vUv + reach * vec2(1, 1)).r));
  float nearest = min(min(corners.x, corners.y), min(corners.z, corners.w));
  float farthest = max(max(corners.x, corners.y), max(corners.z, corners.w));
  if (farthest < nearest * 1.03) {
    // One surface: one sample does. Open sky has no film.
    if (nearest < SKY_DEPTH) film = measureFilm(ray, dot(corners, vec4(0.25)));
  } else {
    for (int i = 0; i < 4; i++) {
      if (corners[i] < SKY_DEPTH) film += 0.25 * measureFilm(ray, corners[i]);
    }
  }
  color = mix(color, HAZE_COLOR, film * (1.0 - wall) * airStrength);
  color = mix(color, vec3(0.93, 0.96, 1.0), measureFlakes(ray, wall > 0.5 ? SKY_DEPTH : viewDepth) * airStrength);
  vec2 corner = (vUv - 0.5) * vec2(1.0, 0.92);
  float edge = smoothstep(0.24, 0.72, length(corner));
  color *= mix(vec3(1.0), vec3(0.17, 0.28, 0.47), edge * 0.85 * airStrength);
  gl_FragColor = vec4(color, 1.0);
}`;
