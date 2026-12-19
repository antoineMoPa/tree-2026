import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import type { CameraPose } from './selfSimilarMap';

/**
 * The film shot in the middle of each dive: the camera sinks toward the house's level and a longer lens
 * draws the mountains up behind it. The shot's weight is 0 at both ends of a level, where the camera
 * must stand exactly on the self-similar path for the loop to close.
 */

const EASE_IN = [0, 0.32] as const;
const EASE_OUT = [0.58, 0.94] as const;
/** The lens at full weight, as a share of the resting field of view. */
const LONG_LENS = 0.7;
/**
 * Camera height over the window, as an angle seen from it. Low enough to put the mountains behind the house,
 * high enough that the line of sight through the window lands on the fire, not on the dark wall over it.
 */
const CAMERA_ELEVATION = MathUtils.degToRad(6.5);
/**
 * On the way the camera sinks under the line of the treetops and looks up at the home: the frame ends three quarters
 * up the hill, and every small fir stands below it. There the village swaps its few firs for the whole grove.
 * Then the camera tilts down to show it, and climbs back as it nears the house.
 * Each move starts before the last one ends: the camera rolls through its low point without a stop.
 */
const SINK = [0, 0.4] as const;
const CLIMB = [0.28, 0.55] as const;
const LOW_ELEVATION = MathUtils.degToRad(-5.6);
const LOOK_UP = [0.02, 0.42] as const;
const LOOK_DOWN = [0.27, 0.53] as const;
/** Zoom progress of the swap. The shot must have its full weight here, or an orbited start could show the snow. */
export const GROVE_SWITCH = 0.33;
/**
 * How far above the window the lens aims, as a share of the half view. Looking up: the frame's bottom edge lies
 * three quarters up the hill. After that: the hill's top stays in view, and the roof too.
 */
const AIM_ABOVE_LOOKING_UP = 0.9;
const AIM_ABOVE = 0;
/**
 * After the climb the camera hangs back, so the whole hill stands in the frame down to its foot, the forest around it.
 * Then it makes up the distance on the way in. Share added to its distance from the window.
 */
const HANG_BACK = [0.27, 0.5] as const;
const CATCH_UP = [0.46, 0.76] as const;
const HANG_BACK_DISTANCE = 0.5;
/** Aim toward the house's middle: the window is at its left. Share of the half view, positive = right. */
const AIM_RIGHT = 0.12;

const UP = new Vector3(0, 1, 0);

/** Rises to 1 and falls back, with a continuous second derivative: the camera never jerks. */
function measureRiseAndFall(progress: number, rise: readonly [number, number], fall: readonly [number, number]): number {
  return MathUtils.smootherstep(progress, ...rise) * (1 - MathUtils.smootherstep(progress, ...fall));
}

export function measureCinematicWeight(progress: number): number {
  return measureRiseAndFall(progress, EASE_IN, EASE_OUT);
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
export function blendPoseTowardShot(pose: CameraPose, subject: Vector3, restFov: number, progress: number): void {
  const weight = measureCinematicWeight(progress);
  if (weight === 0) return;
  const halfTan = (fov: number): number => Math.tan(MathUtils.degToRad(fov / 2));
  const shotHalfTan = halfTan(restFov * LONG_LENS);
  toCamera.subVectors(pose.position, subject);
  // A longer lens from further back: the house keeps its size on screen.
  const distance = toCamera.length() * (halfTan(restFov) / shotHalfTan)
    * (1 + HANG_BACK_DISTANCE * measureRiseAndFall(progress, HANG_BACK, CATCH_UP));
  toCamera.setY(0).normalize();
  const elevation = MathUtils.lerp(CAMERA_ELEVATION, LOW_ELEVATION, measureRiseAndFall(progress, SINK, CLIMB));
  const aimAbove = MathUtils.lerp(AIM_ABOVE, AIM_ABOVE_LOOKING_UP, measureRiseAndFall(progress, LOOK_UP, LOOK_DOWN));
  shotPosition.copy(subject).addScaledVector(toCamera, distance * Math.cos(elevation));
  shotPosition.y += distance * Math.sin(elevation);

  shotTurn.setFromRotationMatrix(lookMatrix.lookAt(shotPosition, subject, UP));
  shotTurn.multiply(aimTurn.setFromAxisAngle(UP, -Math.atan(AIM_RIGHT * shotHalfTan)));
  shotTurn.multiply(aimTurn.setFromAxisAngle(toCamera.set(1, 0, 0), Math.atan(aimAbove * shotHalfTan)));

  pose.position.lerp(shotPosition, weight);
  pose.quaternion.slerp(shotTurn, weight);
}
