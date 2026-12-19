import { Color } from 'three';

/**
 * The winter sky, shared by the painted panorama (scripts/bake-rockies.mjs), the dome that shows it and the white film in the air,
 * so far ground, mountains and sky melt into one haze. Colors are linear.
 */

/** The part of the horizon the panorama covers, in radians from −z toward +x: what the dive looks at (mirrored beyond). */
export const PANORAMA_AZIMUTH: readonly [number, number] = [-1.6, 0.45];
export const PANORAMA_ELEVATION: readonly [number, number] = [-0.1, 0.202];
/** The panorama hangs this much lower than it was painted: the dive looks down a little, and the foothills should meet the snowfield. */
export const PANORAMA_DROP = 0.088;

const formatColor = (hex: string): string => {
  const c = new Color(hex);
  return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`;
};

export const WINTER_SKY_GLSL = /* glsl */ `
const vec3 HAZE_COLOR = ${formatColor('#dbe7f3')};
/** Azimuth from -z toward +x, then elevation. */
vec2 measureSkyAngles(vec3 direction) {
  return vec2(atan(direction.x, -direction.z), asin(clamp(direction.y, -1.0, 1.0)));
}
vec3 paintWinterSky(float elevation) {
  float up = clamp(elevation / 1.2, 0.0, 1.0);
  vec3 sky = mix(HAZE_COLOR, ${formatColor('#a9c9ea')}, 1.0 - exp(-up * 9.0));
  return mix(sky, ${formatColor('#6f9fd2')}, smoothstep(0.1, 1.0, up));
}
`;

/** Bounds as GLSL literals. */
export const PANORAMA_BOUNDS_GLSL = /* glsl */ `
const vec2 PANORAMA_AZIMUTH = vec2(${PANORAMA_AZIMUTH.map((v) => v.toFixed(4)).join(', ')});
const vec2 PANORAMA_ELEVATION = vec2(${PANORAMA_ELEVATION.map((v) => v.toFixed(4)).join(', ')});
`;
