import { ShaderChunk } from 'three';

/**
 * three runs its full BRDF for every point light on every pixel, even past the light's range or on faces
 * turned away from it, where the result is zero. This skips those: same image, less work.
 * Call before any material compiles.
 */
export function skipUnlitPointLights(): void {
  const call = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
  const chunk = ShaderChunk.lights_fragment_begin;
  const start = chunk.indexOf('getPointLightInfo(');
  const at = chunk.indexOf(call, start);
  if (start < 0 || at < 0) throw new Error('three changed its point light loop: update skipUnlitPointLights');
  // Clearcoat reflects with its own normal: there, only the range decides.
  ShaderChunk.lights_fragment_begin = `
#ifdef USE_CLEARCOAT
  #define IS_POINT_LIT( light ) light.visible
#else
  #define IS_POINT_LIT( light ) ( light.visible && dot( geometryNormal, light.direction ) > 0.0 )
#endif
${chunk.slice(0, at)}if ( IS_POINT_LIT( directLight ) ) { ${call} }${chunk.slice(at + call.length)}`;
}
