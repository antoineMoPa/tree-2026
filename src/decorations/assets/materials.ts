// Material helpers. Units: 1 world unit = 1 cm. Village pieces are 1:48 (O scale).
import * as THREE from 'three';

export const VILLAGE_SCALE = 48;

export function createSurfaceMaterial(color: THREE.ColorRepresentation, roughness = 0.7, metalness = 0,
  extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
}

export function createGlossyMaterial(color: THREE.ColorRepresentation, roughness = 0.25,
  extra: THREE.MeshPhysicalMaterialParameters = {}): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({ color, roughness, clearcoat: 1, clearcoatRoughness: 0.08, ...extra });
}

export function createMetalMaterial(color: THREE.ColorRepresentation, roughness = 0.3): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness: 1 });
}

/** A light source surface: tone-mapped above 1 so the bloom pass picks it up. */
export function createGlowMaterial(color: THREE.ColorRepresentation, intensity = 3, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: intensity, roughness: 0.35, ...extra });
}

export function createSnowMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: 0xf4f7ff, roughness: 0.85, metalness: 0 });
}

export function createIceMaterial(tint: THREE.ColorRepresentation): THREE.MeshPhysicalMaterial {
  // No transmission here (unlike the asset viewer): it would re-render the whole 3M-triangle tree
  // into a transmission buffer every frame. Alpha-blended glass with a clearcoat reads close enough at ornament size.
  return new THREE.MeshPhysicalMaterial({
    color: tint, roughness: 0.08, metalness: 0, transparent: true, opacity: 0.55, ior: 1.31,
    clearcoat: 1, clearcoatRoughness: 0.05, depthWrite: false,
  });
}

/** A soft radial gradient, used for light pools on the ground (cheap fake bounce light). */
let glowPoolTexture: THREE.CanvasTexture | null = null;
export function getGlowPoolTexture(): THREE.CanvasTexture {
  if (glowPoolTexture) return glowPoolTexture;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  glowPoolTexture = new THREE.CanvasTexture(c);
  glowPoolTexture.colorSpace = THREE.SRGBColorSpace;
  return glowPoolTexture;
}

/** A flat additive glow decal lying on the ground at y. */
export function createGlowPool(color: THREE.ColorRepresentation, radius: number, strength = 0.6): THREE.Mesh {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(radius * 2, radius * 2),
    new THREE.MeshBasicMaterial({
      map: getGlowPoolTexture(), color: new THREE.Color(color).multiplyScalar(strength),
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    }),
  );
  m.rotation.x = -Math.PI / 2;
  m.renderOrder = 2;
  m.castShadow = false;
  m.receiveShadow = false;
  m.name = 'glow_pool';
  return m;
}

export function createStripeTexture(colors: readonly string[], stripes: number, horizontal = false, size = 256): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const step = size / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = colors[i % colors.length]!;
    if (horizontal) ctx.fillRect(0, i * step, size, step + 1);
    else ctx.fillRect(i * step, 0, step + 1, size);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export const FESTIVE_REDS = ['#b3122e', '#c8102e', '#9e1b32'] as const;
export const HOUSE_WALL_COLORS = ['#e8dcc4', '#c9a27e', '#8f3b2e', '#d9c6a5', '#6f8a7a', '#b8c4cf', '#efe6d2', '#a14a3b'] as const;
export const ROOF_COLORS = ['#3b3f4a', '#5a3a2c', '#2f4a3a', '#6b2b2b', '#4a4f5c'] as const;
export const WARM_LIGHT = '#ffb35c';
