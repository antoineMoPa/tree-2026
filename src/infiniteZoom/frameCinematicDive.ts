import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import type { CameraPose } from './selfSimilarMap';

/**
 * The film shot in the middle of each dive: the camera sinks toward the house's level and a longer lens
 * draws the mountains up behind it. The shot's weight is 0 at both ends of a level, where the camera
 * must stand exactly on the self-similar path for the loop to close.
 */

const EASE_IN = [0.06, 0.36] as const;
const EASE_OUT = [0.62, 0.9] as const;
/** The lens at full weight, as a share of the resting field of view. */
const LONG_LENS = 0.7;
/**
 * Camera height over the window, as an angle seen from it. Low enough to put the mountains behind the house,
 * high enough that the line of sight through the window lands on the fire, not on the dark wall over it.
 */
const CAMERA_ELEVATION = MathUtils.degToRad(6.5);
/** How far above the window the lens aims, as a share of the half view: the house sits low, sky and peaks above. */
const AIM_ABOVE = 0.3;
/** Aim toward the house's middle: the window is at its left. Share of the half view, positive = right. */
const AIM_RIGHT = 0.12;

const UP = new Vector3(0, 1, 0);

export function measureCinematicWeight(progress: number): number {
  return MathUtils.smoothstep(progress, ...EASE_IN) * (1 - MathUtils.smoothstep(progress, ...EASE_OUT));
}

export function measureCinematicFov(restFov: number, weight: number): number {
  return restFov * MathUtils.lerp(1, LONG_LENS, weight);
}

const toCamera = new Vector3();
const shotPosition = new Vector3();
const shotTurn = new Quaternion();
const aimTurn = new Quaternion();
const lookMatrix = new Matrix4();

/** Blends `pose` (on the dive path) toward the film shot of `subject`, the window's center. */
export function blendPoseTowardShot(pose: CameraPose, subject: Vector3, restFov: number, weight: number): void {
  if (weight === 0) return;
  const halfTan = (fov: number): number => Math.tan(MathUtils.degToRad(fov / 2));
  const shotFov = restFov * LONG_LENS;
  toCamera.subVectors(pose.position, subject);
  // A longer lens from further back: the house keeps its size on screen.
  const distance = toCamera.length() * (halfTan(restFov) / halfTan(shotFov));
  toCamera.setY(0).normalize();
  shotPosition.copy(subject).addScaledVector(toCamera, distance * Math.cos(CAMERA_ELEVATION));
  shotPosition.y += distance * Math.sin(CAMERA_ELEVATION);

  shotTurn.setFromRotationMatrix(lookMatrix.lookAt(shotPosition, subject, UP));
  shotTurn.multiply(aimTurn.setFromAxisAngle(UP, -Math.atan(AIM_RIGHT * halfTan(shotFov))));
  shotTurn.multiply(aimTurn.setFromAxisAngle(toCamera.set(1, 0, 0), Math.atan(AIM_ABOVE * halfTan(shotFov))));

  pose.position.lerp(shotPosition, weight);
  pose.quaternion.slerp(shotTurn, weight);
}
