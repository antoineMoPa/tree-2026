import * as THREE from 'three';

/**
 * Subtle falling snow, integrated at second order:
 *   acceleration = drag · (curl wind + fall speed − velocity)
 *   velocity    += acceleration · dt
 *   position    += velocity · dt
 * The wind is the curl of an analytic sinusoid potential: divergence-free, so flakes swirl and curl
 * instead of bunching up, and cheap enough to evaluate per flake on the CPU. One draw call.
 */

export interface SnowVolume {
  min: THREE.Vector3;
  max: THREE.Vector3;
}

const FLAKE_COUNT = 1200;
const FALL_SPEED = 0.22; // m/s, terminal velocity of a light flake
const WIND_STRENGTH = 0.16; // m/s
const DRAG = 1.6; // 1/s: how fast a flake's velocity follows the wind

/** Curl of the potential Ψ = (sin(1.3y + 0.7t) + sin(0.9z + 0.3t), sin(1.1z + 0.5t) + sin(1.7x − 0.4t), sin(1.5x + 0.6t) + sin(1.2y − 0.8t)). */
function sampleCurlWind(x: number, y: number, z: number, t: number, out: THREE.Vector3): THREE.Vector3 {
  // ∂Ψz/∂y − ∂Ψy/∂z
  const cx = 1.2 * Math.cos(1.2 * y - 0.8 * t) - 1.1 * Math.cos(1.1 * z + 0.5 * t);
  // ∂Ψx/∂z − ∂Ψz/∂x
  const cy = 0.9 * Math.cos(0.9 * z + 0.3 * t) - 1.5 * Math.cos(1.5 * x + 0.6 * t);
  // ∂Ψy/∂x − ∂Ψx/∂y
  const cz = 1.7 * Math.cos(1.7 * x - 0.4 * t) - 1.3 * Math.cos(1.3 * y + 0.7 * t);
  return out.set(cx, cy, cz);
}

const VERTEX_SHADER = /* glsl */ `
  attribute float size;
  attribute float alpha;
  varying float vAlpha;
  void main() {
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    // World-size flakes, clamped so one close to the camera never becomes a blob.
    gl_PointSize = clamp(size * 1500.0 / -mvPosition.z, 1.6, 8.0);
    vAlpha = alpha * smoothstep(0.25, 0.9, -mvPosition.z);
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float soft = smoothstep(0.5, 0.1, d);
    gl_FragColor = vec4(vec3(0.92, 0.94, 1.0), soft * vAlpha);
  }
`;

export interface FallingSnow {
  points: THREE.Points;
  animate(time: number, delta: number): void;
}

export function buildFallingSnow(volume: SnowVolume): FallingSnow {
  const positions = new Float32Array(FLAKE_COUNT * 3);
  const velocities = new Float32Array(FLAKE_COUNT * 3);
  const sizes = new Float32Array(FLAKE_COUNT);
  const alphas = new Float32Array(FLAKE_COUNT);
  /** Per-flake wind response, so neighbours don't move in lockstep. */
  const responses = new Float32Array(FLAKE_COUNT);
  const span = new THREE.Vector3().subVectors(volume.max, volume.min);

  const respawn = (i: number, anywhereInHeight: boolean): void => {
    positions[i * 3] = volume.min.x + Math.random() * span.x;
    positions[i * 3 + 1] = anywhereInHeight ? volume.min.y + Math.random() * span.y : volume.max.y;
    positions[i * 3 + 2] = volume.min.z + Math.random() * span.z;
    velocities[i * 3] = 0;
    velocities[i * 3 + 1] = -FALL_SPEED;
    velocities[i * 3 + 2] = 0;
  };
  for (let i = 0; i < FLAKE_COUNT; i++) {
    respawn(i, true);
    sizes[i] = 0.002 + Math.random() * 0.004;
    alphas[i] = 0.35 + Math.random() * 0.45;
    responses[i] = 0.6 + Math.random() * 0.8;
  }

  const geometry = new THREE.BufferGeometry();
  const positionAttribute = new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', positionAttribute);
  geometry.setAttribute('size', new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute('alpha', new THREE.BufferAttribute(alphas, 1));
  geometry.boundingBox = new THREE.Box3(volume.min.clone(), volume.max.clone());
  geometry.boundingSphere = geometry.boundingBox.getBoundingSphere(new THREE.Sphere());

  const material = new THREE.ShaderMaterial({
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
  });
  const points = new THREE.Points(geometry, material);
  points.name = 'falling-snow';
  points.renderOrder = 3;

  const wind = new THREE.Vector3();
  return {
    points,
    animate(time: number, delta: number) {
      const dt = Math.min(delta, 1 / 30);
      for (let i = 0; i < FLAKE_COUNT; i++) {
        const p = i * 3;
        sampleCurlWind(positions[p]!, positions[p + 1]!, positions[p + 2]!, time * 0.6, wind);
        const response = responses[i]! * WIND_STRENGTH;
        // Second order: the wind field sets the acceleration, not the velocity.
        velocities[p] = velocities[p]! + DRAG * (wind.x * response - velocities[p]!) * dt;
        velocities[p + 1] = velocities[p + 1]! + DRAG * (wind.y * response * 0.5 - FALL_SPEED - velocities[p + 1]!) * dt;
        velocities[p + 2] = velocities[p + 2]! + DRAG * (wind.z * response - velocities[p + 2]!) * dt;
        positions[p] = positions[p]! + velocities[p]! * dt;
        positions[p + 1] = positions[p + 1]! + velocities[p + 1]! * dt;
        positions[p + 2] = positions[p + 2]! + velocities[p + 2]! * dt;
        const outside = positions[p + 1]! < volume.min.y
          || positions[p]! < volume.min.x || positions[p]! > volume.max.x
          || positions[p + 2]! < volume.min.z || positions[p + 2]! > volume.max.z;
        if (outside) respawn(i, false);
      }
      positionAttribute.needsUpdate = true;
    },
  };
}
