import { BufferAttribute, Color, ShaderChunk, Vector3, type BufferGeometry, type Mesh, type MeshStandardMaterial, type PointLight } from 'three';

/**
 * Merges the tree's fixed point lights into one light per needle-strip vertex: their summed color and their
 * average direction. Needles overlap many times per pixel, so one light to shade instead of five counts.
 * The lights must not move or change brightness afterwards, and share the needles' parent space.
 */

/** three's own falloff for a point light with a range and decay 2. */
function measureFalloff(distance: number, range: number): number {
  const window = Math.max(0, 1 - (distance / range) ** 4);
  return (window * window) / Math.max(distance * distance, 0.01);
}

function removePointLightLoop(lightsChunk: string): string {
  const condition = '#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )';
  if (!lightsChunk.includes(condition)) throw new Error('three changed its point light loop: update bakeLightsIntoNeedles');
  return lightsChunk.replace(condition, '#if 0');
}

function mergeLightsPerVertex(geometry: BufferGeometry, lights: readonly PointLight[]): void {
  const positions = geometry.getAttribute('position');
  const colors = new Float32Array(positions.count * 3);
  const directions = new Float32Array(positions.count * 3);
  const vertex = new Vector3(), toLight = new Vector3(), direction = new Vector3(), color = new Color(), light = new Color();
  for (let i = 0; i < positions.count; i++) {
    vertex.fromBufferAttribute(positions, i);
    direction.set(0, 0, 0);
    color.setRGB(0, 0, 0);
    for (const source of lights) {
      toLight.subVectors(source.position, vertex);
      const distance = toLight.length();
      light.copy(source.color).multiplyScalar(source.intensity * measureFalloff(distance, source.distance));
      color.add(light);
      direction.addScaledVector(toLight, (light.r + light.g + light.b) / Math.max(distance, 1e-6));
    }
    color.toArray(colors, i * 3);
    direction.normalize().toArray(directions, i * 3);
  }
  geometry.setAttribute('mergedLightColor', new BufferAttribute(colors, 3));
  geometry.setAttribute('mergedLightDirection', new BufferAttribute(directions, 3));
}

export function bakeLightsIntoNeedles(needles: Mesh<BufferGeometry, MeshStandardMaterial>, lights: readonly PointLight[]): void {
  mergeLightsPerVertex(needles.geometry, lights);
  const { material } = needles;
  const previousCompile = material.onBeforeCompile.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    previousCompile(shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec3 mergedLightColor;
attribute vec3 mergedLightDirection;
varying vec3 vMergedLightColor;
varying vec3 vMergedLightDirection;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  vMergedLightColor = mergedLightColor;
  vMergedLightDirection = normalMatrix * mergedLightDirection;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMergedLightColor;\nvarying vec3 vMergedLightDirection;')
      .replace('#include <lights_fragment_begin>', `${removePointLightLoop(ShaderChunk.lights_fragment_begin)}
  IncidentLight mergedLight;
  mergedLight.color = vMergedLightColor;
  mergedLight.direction = normalize(vMergedLightDirection);
  mergedLight.visible = true;
  RE_Direct(mergedLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);`);
  };
}
