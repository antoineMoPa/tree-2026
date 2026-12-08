/**
 * Relief + material shading for text, ported from material_type.html (one layer, no backdrop):
 * height = a rolled plateau driven by the signed distance; normals by finite differences;
 * gold = a conductor reflecting a procedural studio (Schlick); wood = a flat-sawn board with grain.
 */

export const MATERIAL_TEXT_VERTEX_SHADER = /* glsl */ `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

export const MATERIAL_TEXT_FRAGMENT_SHADER = /* glsl */ `#version 300 es
precision highp float;
precision highp int;

uniform sampler2D uSdf;
uniform vec2 uResolution;
uniform float uK;          // device px per mm, for the relief
uniform float uGrainK;     // device px per mm, for wood grain and brushing (never finer than a pixel or two)
uniform int uKind;         // 0 gold, 1 wood
uniform vec3 uColor;       // gold: F0; wood: base colour
uniform vec4 uShape;       // thicknessMm, rollMm, puff, edgeSoftMm
uniform float uSheen;
uniform vec2 uToLight;
uniform float uViewHeight; // window height, device px: the camera sits over the screen, not over this block
uniform sampler2D uScene;   // snapshot of the rendered frame (mipmapped)
uniform int uHasScene;
uniform vec2 uBlockOrigin;  // this block's top-left in the window, device px
uniform vec2 uViewport;     // window size, device px
uniform vec2 uLightScreen;  // the tree's glow on screen, device px
out vec4 outColor;

const float PI = 3.14159265;

float hash2(ivec2 c, int seed) {
  uint h = (uint(c.x) * 374761393u) ^ (uint(c.y) * 668265263u) ^ (uint(seed) * 1442695041u);
  h = (h ^ (h >> 13u)) * 1274126177u;
  h ^= h >> 16u;
  return float(h) / 4294967296.0;
}
float valueNoise(vec2 x, int seed) {
  vec2 i = floor(x), f = x - i;
  vec2 u = f * f * (3.0 - 2.0 * f);
  ivec2 c = ivec2(i);
  float a = hash2(c, seed), b = hash2(c + ivec2(1, 0), seed), d = hash2(c + ivec2(0, 1), seed), e = hash2(c + ivec2(1, 1), seed);
  return (a + (b - a) * u.x + (d - a) * u.y + (a - b - d + e) * u.x * u.y) * 2.0 - 1.0;
}
float smoothNoise(vec2 x, int seed) {
  return 0.7 * valueNoise(x, seed) + 0.3 * valueNoise(x * 2.03 + vec2(5.1, 1.7), seed + 17);
}

// ---------- wood: flat-sawn (cathedral) board, grain along x ----------
struct Wood { float late; float pore; float fibre; float tone; };
Wood woodAt(vec2 m) {
  m += vec2(633.0, 21.0);
  const float RING_MM = 3.4;
  float wander = 5.0 * smoothNoise(vec2(m.x / 160.0, 1.3), 81);
  float pith = 9.0 * smoothNoise(vec2(m.x / 260.0, 3.7), 83);
  float dy = m.y - pith + wander, depth = 10.0;
  float r = sqrt(dy * dy + depth * depth) + 0.09 * m.x + 2.0 * smoothNoise(m * vec2(0.006, 0.035), 84);
  float phase = r / RING_MM;
  float year = floor(phase);
  float shift = 0.12 * sin(year * 2.37);
  Wood w;
  w.late = smoothstep(0.34 + shift, 0.83 + shift, cos(phase * 2.0 * PI));
  float group = phase / 12.0;
  w.tone = 0.6 * (mix(hash2(ivec2(int(floor(group)), 0), 92), hash2(ivec2(int(floor(group)) + 1, 0), 92), smoothstep(0.0, 1.0, fract(group))) - 0.5)
         + 0.045 * sin(year * 2.17) + 0.018 * sin(year * 5.13);
  w.fibre = 0.55 * valueNoise(m * vec2(0.04, 0.44), 83) + 0.35 * valueNoise(m * vec2(0.18, 2.0), 84) + 0.2 * valueNoise(m * vec2(0.9, 9.0), 85)
          + 0.4 * smoothNoise(m * vec2(0.01, 0.06), 93);
  vec2 pg = m * vec2(0.9, 3.2), pl = fract(pg) - 0.5;
  w.pore = step(0.76, hash2(ivec2(floor(pg)), 86)) * (1.0 - smoothstep(0.12, 0.3, length(pl * vec2(0.5, 1.6)))) * (1.0 - 0.55 * w.late);
  return w;
}
vec3 woodAlbedo(vec2 m, vec3 base) {
  Wood w = woodAt(m);
  vec3 c = mix(base * 1.12, base * 0.6, w.late * 0.55);
  c *= 1.0 + 0.5 * w.tone;
  c *= 1.0 + 0.22 * w.fibre;
  c *= 1.0 - 0.38 * w.pore;
  return c * vec3(1.02, 0.99, 0.94);
}
float woodRelief(vec2 m) {
  Wood w = woodAt(m);
  return 0.03 * w.fibre + 0.025 * w.late - 0.04 * w.pore;
}

// ---------- metal: a procedural studio instead of an HDR world ----------
vec3 reflectStudio(vec3 r, float rough) {
  vec2 L = uToLight, side = vec2(-L.y, L.x);
  float along = dot(r.xy, L), across = dot(r.xy, side);
  float w = 0.09 + rough * 0.3;
  vec3 c = mix(vec3(0.05, 0.05, 0.06), vec3(0.55, 0.56, 0.6), smoothstep(-0.4, 0.45, along + 0.15 * across));
  c += vec3(0.65) * exp(-pow((across - 0.16) / w, 2.0)) * smoothstep(-0.5, 0.2, along);
  c += vec3(0.28, 0.3, 0.36) * exp(-pow((across + 0.24) / (w * 1.4), 2.0));
  c += vec3(2.0, 1.95, 1.85) * exp(-pow((along - 0.55) / (w * 1.6), 2.0));
  c += vec3(0.3) * exp(-pow((along + 0.6) / (w * 2.0), 2.0));
  return c;
}
float metalGrooves(vec2 m) {
  float brush = 0.6 * valueNoise(m * vec2(0.25, 22.0), 91) + 0.4 * valueNoise(m * vec2(0.6, 55.0), 92);
  vec2 sg = m / 6.0, sc = floor(sg);
  float a = (hash2(ivec2(sc), 93) - 0.5) * 1.2;
  vec2 dir = vec2(cos(a), sin(a)), d = (fract(sg) - 0.5) * 6.0;
  float scratch = step(0.55, hash2(ivec2(sc), 94)) * (1.0 - smoothstep(0.02, 0.07, abs(dot(d, vec2(-dir.y, dir.x))))) * step(abs(dot(d, dir)), 2.2);
  return brush - 2.0 * scratch;
}

// ---------- the real scene, from a snapshot ----------
vec3 sceneAt(vec2 screenPx, vec2 uvOffset, float lod) {
  vec2 uv = clamp(screenPx / uViewport + uvOffset, 0.001, 0.999);
  return pow(textureLod(uScene, uv, lod).rgb, vec3(1.6));
}
const vec3 TREE_GLOW = vec3(1.0, 0.84, 0.64);

float sdfAt(vec2 p) {
  vec2 uv = p / uResolution;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return -1e4;
  return texture(uSdf, uv).r;
}
float coverageOf(float s) {
  return clamp(s / max(0.6, uShape.w * uK) + 0.5, 0.0, 1.0);
}
float heightAt(vec2 p, bool detailed) {
  float s = sdfAt(p);
  float c = coverageOf(s);
  if (c <= 0.0) return 0.0;
  float roll = smoothstep(-0.5, uShape.y * uK, s);
  float dome = smoothstep(0.0, uShape.y * uK * 3.0, s);
  float plateau = uShape.x * uK * (0.35 + 0.65 * roll) * (1.0 - uShape.z + uShape.z * dome);
  if (detailed) {
    vec2 g = p / uGrainK;
    if (uKind == 1) plateau += uK * woodRelief(g);
    else plateau += uK * (0.012 * metalGrooves(g) + 0.35 * smoothNoise(g / 60.0, 95));
  }
  return c * plateau;
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uResolution.y - gl_FragCoord.y);
  float cover = coverageOf(sdfAt(p));
  if (cover <= 0.0) { outColor = vec4(0.0); return; }

  float h = heightAt(p, true);
  float dx = heightAt(p + vec2(1.0, 0.0), true) - h;
  float dy = heightAt(p + vec2(0.0, 1.0), true) - h;
  vec3 n = normalize(vec3(-dx, -dy, 1.0));
  vec2 screenPx = uBlockOrigin + p;
  bool lit = uHasScene == 1;
  // In the scene, the key light is the tree: low, from wherever it sits on screen relative to this pixel.
  vec2 toLight = lit ? normalize(uLightScreen - screenPx + vec2(0.0, 1e-3)) : uToLight;
  float el = radians(lit ? 24.0 : 38.0);
  vec3 L = vec3(toLight * cos(el), sin(el));
  float lambert = max(0.0, dot(n, L)) / L.z;
  float light = 1.0 + 0.75 * (lambert - 1.0);
  vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
  float spec = uSheen * pow(max(0.0, dot(n, H)), 40.0) * 0.9;

  // Ambient occlusion from a cheap height: the bevel's foot darkens a little.
  float hc = heightAt(p, false);
  float R = 2.2 * uK;
  float ao = heightAt(p + vec2(R, R) * 0.7071, false) + heightAt(p + vec2(-R, R) * 0.7071, false)
           + heightAt(p + vec2(R, -R) * 0.7071, false) + heightAt(p - vec2(R, R) * 0.7071, false);
  float shade = 1.0 - 0.3 * clamp((ao / 4.0 - hc) / (1.2 * uK), 0.0, 1.0);

  vec3 c;
  if (uKind == 1) {
    vec3 tint = vec3(1.0);
    if (lit) {
      // The room's colour around the text, normalised: it tints the wood without darkening it.
      vec3 ambient = sceneAt(screenPx, vec2(0.0), 6.0);
      float lum = max(dot(ambient, vec3(0.2126, 0.7152, 0.0722)), 0.02);
      tint = mix(vec3(1.0), clamp(ambient / lum, 0.0, 1.6), 0.2) * mix(vec3(1.0), TREE_GLOW * 1.2, 0.2);
    }
    c = woodAlbedo(p / uGrainK, uColor) * light * shade * tint + spec * shade * (lit ? TREE_GLOW : vec3(1.0));
  } else {
    vec3 view = normalize(vec3((p - 0.5 * uResolution) / (1.4 * uViewHeight), -1.0));
    vec3 r = reflect(view, n);
    float facing = clamp(n.z, 0.0, 1.0);
    vec3 fres = uColor + (1.0 - uColor) * pow(1.0 - facing, 5.0);
    vec3 env;
    if (lit) {
      // Mirror the blurred room (brushed metal), plus a streak where bevels face the tree's glow.
      vec3 room = sceneAt(screenPx, r.xy * 0.3, 3.5);
      // The room is orange-brown; at full hue, gold times orange reads as copper.
      room = mix(vec3(dot(room, vec3(0.2126, 0.7152, 0.0722))), room, 0.35);
      float along = dot(r.xy, toLight);
      vec3 glint = TREE_GLOW * 2.2 * exp(-pow((along - 0.5) / 0.2, 2.0));
      env = 0.3 * reflectStudio(r, 0.22) + 2.4 * room + glint;
    } else {
      env = reflectStudio(r, 0.22);
    }
    c = fres * env * (0.35 + 0.65 * shade);
  }
  float grain = (hash2(ivec2(p), 77) - 0.5) * 0.025;
  c = pow(clamp(c + grain, 0.0, 1.0), vec3(1.0 / 1.05));
  outColor = vec4(c * cover, cover);
}
`;
