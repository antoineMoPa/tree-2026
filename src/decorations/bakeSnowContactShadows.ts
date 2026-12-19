import * as THREE from 'three';

/**
 * Baked shadows on the foam snow for objects that never move (houses, gifts).
 * The live shadow map is one 2048² spot map over the whole room: too coarse to ground
 * a 20 cm gift. Instead, each object's footprint is painted once into a canvas as a tight
 * contact shadow plus a soft cast shadow, and the snow multiplies it into its color.
 * Cost: one texture lookup on the snow, no extra draw calls.
 */

/** An object's base rectangle and height, in world meters. */
export interface ShadowFootprint {
  corners: THREE.Vector3[];
  height: number;
}

const TEXTURE_SIZE = 1024;

/**
 * Measures `object`'s axis-aligned box in its own frame (so a turned house keeps a tight box),
 * then returns that base rectangle in `space`'s frame. Call it before batching removes the parts.
 */
export function measureShadowFootprint(object: THREE.Object3D, space: THREE.Object3D): ShadowFootprint {
  const saved = { position: object.position.clone(), quaternion: object.quaternion.clone(), scale: object.scale.clone() };
  const parent = object.parent;
  object.removeFromParent();
  object.position.set(0, 0, 0);
  object.quaternion.identity();
  object.scale.set(1, 1, 1);
  object.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(object, true);
  object.position.copy(saved.position);
  object.quaternion.copy(saved.quaternion);
  object.scale.copy(saved.scale);
  parent?.add(object);
  space.updateMatrixWorld(true);
  const toSpace = new THREE.Matrix4().copy(space.matrixWorld).invert().multiply(object.matrixWorld);
  const corners = [
    new THREE.Vector3(box.min.x, 0, box.min.z), new THREE.Vector3(box.max.x, 0, box.min.z),
    new THREE.Vector3(box.max.x, 0, box.max.z), new THREE.Vector3(box.min.x, 0, box.max.z),
  ].map((corner) => corner.applyMatrix4(toSpace));
  const top = new THREE.Vector3(0, box.max.y, 0).applyMatrix4(toSpace);
  return { corners, height: top.y - corners[0]!.y };
}

/** Moves footprints from a parent's frame (e.g. the village, in cm) to world meters. */
export function moveFootprintsToWorld(footprints: ShadowFootprint[], from: THREE.Object3D): ShadowFootprint[] {
  from.updateMatrixWorld(true);
  const scale = from.getWorldScale(new THREE.Vector3()).y;
  return footprints.map((footprint) => ({
    corners: footprint.corners.map((corner) => corner.clone().applyMatrix4(from.matrixWorld)),
    height: footprint.height * scale,
  }));
}

function traceFootprint(context: CanvasRenderingContext2D, corners: THREE.Vector3[], toPixel: (p: THREE.Vector3) => [number, number],
  grow: number, shift: THREE.Vector3): void {
  const center = corners.reduce((sum, c) => sum.add(c), new THREE.Vector3()).multiplyScalar(1 / corners.length);
  context.beginPath();
  corners.forEach((corner, i) => {
    const grown = corner.clone().sub(center).multiplyScalar(grow).add(center).add(shift);
    const [x, y] = toPixel(grown);
    if (i === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  });
  context.closePath();
}

function paintShadowTexture(bounds: THREE.Box3, span: number, footprints: readonly ShadowFootprint[], lightCenter: THREE.Vector3): THREE.CanvasTexture {
  const pixelsPerMeter = TEXTURE_SIZE / span;
  const toPixel = (p: THREE.Vector3): [number, number] => [(p.x - bounds.min.x) * pixelsPerMeter, (p.z - bounds.min.z) * pixelsPerMeter];

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = TEXTURE_SIZE;
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
  context.globalCompositeOperation = 'multiply';
  // shadowBlur works everywhere (ctx.filter doesn't in older Safari): draw the shape off-canvas,
  // and let its blurred shadow land back in place.
  const OFFSET = TEXTURE_SIZE * 2;
  const paintBlurred = (shape: () => void, blurPx: number, darkness: number): void => {
    context.save();
    context.translate(-OFFSET, 0);
    shape();
    context.shadowOffsetX = OFFSET;
    context.shadowBlur = blurPx;
    const level = Math.round(255 * (1 - darkness));
    context.shadowColor = `rgb(${level}, ${level}, ${Math.min(255, level + 12)})`;
    context.fillStyle = '#000';
    context.fill();
    context.restore();
  };

  for (const footprint of footprints) {
    const center = footprint.corners.reduce((sum, c) => sum.add(c), new THREE.Vector3()).multiplyScalar(1 / footprint.corners.length);
    const away = center.clone().sub(lightCenter).setY(0);
    const reach = Math.min(footprint.height * 0.45, 0.12);
    const castShift = away.lengthSq() > 0 ? away.normalize().multiplyScalar(reach) : new THREE.Vector3();
    const heightPx = footprint.height * pixelsPerMeter;
    // Soft cast shadow, stretched away from the tree.
    paintBlurred(() => traceFootprint(context, footprint.corners, toPixel, 1.05, castShift.clone().multiplyScalar(0.6)), heightPx * 0.55, 0.38);
    // Wide ambient occlusion around the base.
    paintBlurred(() => traceFootprint(context, footprint.corners, toPixel, 1.12, new THREE.Vector3()), heightPx * 0.3, 0.32);
    // Tight contact line where it touches the snow.
    paintBlurred(() => traceFootprint(context, footprint.corners, toPixel, 1.02, new THREE.Vector3()), 3, 0.55);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false;
  texture.channel = 1;
  texture.anisotropy = 4;
  return texture;
}

/** Shadows of things that come and go: multiplied in at `strength`, over the permanent ones. */
function addFadingShadows(material: THREE.Material, texture: THREE.Texture): (strength: number) => void {
  const strength: THREE.IUniform<number> = { value: 0 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.fadingShadows = { value: texture };
    shader.uniforms.fadingStrength = strength;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D fadingShadows;\nuniform float fadingStrength;')
      .replace('#include <map_fragment>', '#include <map_fragment>\n  diffuseColor.rgb *= mix(vec3(1.0), texture2D(fadingShadows, vMapUv).rgb, fadingStrength);');
  };
  return (value) => {
    strength.value = value;
  };
}

/**
 * Paints the shadows of `footprints` (world meters) into a texture laid over the snow's XZ bounds
 * and sets it as the snow's color map on uv channel 1. `lightCenter` is where the light comes from
 * in XZ (the glowing tree): cast shadows fall away from it. Returns the fader of `fadingFootprints`' shadows.
 */
export function bakeSnowContactShadows(snow: THREE.Mesh, footprints: ShadowFootprint[], fadingFootprints: ShadowFootprint[], lightCenter: THREE.Vector3): (strength: number) => void {
  const geometry = snow.geometry;
  geometry.computeBoundingBox();
  const bounds = geometry.boundingBox!;
  const span = Math.max(bounds.max.x - bounds.min.x, bounds.max.z - bounds.min.z);
  const position = geometry.getAttribute('position');
  const uv1 = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    uv1[i * 2] = (position.getX(i) - bounds.min.x) / span;
    uv1[i * 2 + 1] = (position.getZ(i) - bounds.min.z) / span;
  }
  geometry.setAttribute('uv1', new THREE.BufferAttribute(uv1, 2));
  const material = snow.material as THREE.MeshStandardMaterial;
  material.map = paintShadowTexture(bounds, span, footprints, lightCenter);
  material.needsUpdate = true;
  return addFadingShadows(material, paintShadowTexture(bounds, span, fadingFootprints, lightCenter));
}
