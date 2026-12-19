import { MirroredRepeatWrapping, SRGBColorSpace, TextureLoader, type Texture } from 'three';
import rockiesUrl from './rockies.webp';

/** The distant mountains over PANORAMA_AZIMUTH × PANORAMA_ELEVATION, painted offline by scripts/bake-rockies.mjs. */
export async function loadRockiesPanorama(): Promise<Texture> {
  const texture = await new TextureLoader().loadAsync(rockiesUrl);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = MirroredRepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}
