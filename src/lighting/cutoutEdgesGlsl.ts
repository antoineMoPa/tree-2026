/**
 * Replaces three's alpha test on alpha-to-coverage cutouts: crisp outlines up close; far away, where details are
 * thinner than a pixel, alpha is their true coverage, raised by `farGain` since stacked cards hide less than they should.
 */
export function buildCutoutEdgesGlsl(farGain: number): string {
  return /* glsl */ `
  vec2 cutoutTexel = fwidth(vMapUv) * vec2(textureSize(map, 0));
  float texelsPerPixel = max(1e-4, max(cutoutTexel.x, cutoutTexel.y));
  float sharpness = clamp(2.0 / texelsPerPixel, 1.0, 8.0);
  float gain = mix(1.0, ${farGain.toFixed(2)}, smoothstep(1.0, 6.0, texelsPerPixel));
  diffuseColor.a = clamp((diffuseColor.a * gain - 0.5) * sharpness + 0.5, 0.0, 1.0);
  if (diffuseColor.a < 0.04) discard;`;
}
