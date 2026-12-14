import { Matrix3, Plane, Quaternion, Vector3 } from 'three';

/**
 * The room contains a tiny copy of itself behind a house window. The map M sends the room onto that copy:
 * M(x) = c + s·R(x − c), a uniform scale s < 1 and a turn R about the vertical, around a fixed point c.
 * Its fractional powers M^t interpolate smoothly between levels, so a camera flown along M^t(home)
 * dives through the window and, at t = 1, sees exactly what it saw at t = 0: an endless zoom.
 */

export interface CameraPose {
  position: Vector3;
  quaternion: Quaternion;
}

/** The window opening in room space; `normal` points out of the house, toward the viewer. */
export interface PortalOpening {
  center: Vector3;
  normal: Vector3;
  clearHalfWidth: number;
  clearHalfHeight: number;
}

export interface SelfSimilarMap {
  scale: number;
  /** Turn per level, radians about +y. */
  yaw: number;
  fixedPoint: Vector3;
  /** The window's plane, normal pointing into the house (toward what one sees through it). */
  windowPlane: Plane;
  applyMapPowerToPose(source: CameraPose, power: number, target: CameraPose): CameraPose;
  applyMapPowerToPlane(source: Plane, power: number, target: Plane): Plane;
}

/** Free space in front of the home camera: the copy's window maps to a plane this far ahead of it (m). */
const HOME_CLEAR_DISTANCE = 0.5;
/** How much of the window a level-end camera may use: the rest is slack for pitch and frame bars. */
const COVERAGE_MARGIN = 0.7;

const UP = new Vector3(0, 1, 0);

function measureHeadingAngle(direction: Vector3): number {
  // Matches three's turn about +y: (1, 0, 0) turned by a lands on (cos a, 0, −sin a).
  return Math.atan2(-direction.z, direction.x);
}

/**
 * Builds M so that M(home) sits right in front of the window, looking straight in, close enough that the
 * opening covers its whole view: there, the view through the window is the home view of the copy.
 */
export function createSelfSimilarMap(home: CameraPose, opening: PortalOpening, verticalFovDeg: number, aspect: number): SelfSimilarMap {
  const forward = new Vector3(0, 0, -1).applyQuaternion(home.quaternion);
  const inward = opening.normal.clone().negate();
  let yaw = measureHeadingAngle(inward) - measureHeadingAngle(forward);
  yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
  const turn = new Quaternion().setFromAxisAngle(UP, yaw);

  const tanVertical = Math.tan((verticalFovDeg * Math.PI) / 360);
  const tanHorizontal = tanVertical * aspect;
  const viewDistance = COVERAGE_MARGIN * Math.min(opening.clearHalfWidth / tanHorizontal, opening.clearHalfHeight / tanVertical);
  const scale = viewDistance / HOME_CLEAR_DISTANCE;

  // M(home) = center − viewDistance·R(forward): solve M(x) = center + s·R(x − q) for its fixed point c.
  const mappedToCenter = home.position.clone().addScaledVector(forward, HOME_CLEAR_DISTANCE);
  const r = new Vector3();
  const columns = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)].map((axis) => axis.applyQuaternion(turn));
  // A = I − s·R, column by column.
  const a = new Matrix3().set(
    1 - scale * columns[0]!.x, -scale * columns[1]!.x, -scale * columns[2]!.x,
    -scale * columns[0]!.y, 1 - scale * columns[1]!.y, -scale * columns[2]!.y,
    -scale * columns[0]!.z, -scale * columns[1]!.z, 1 - scale * columns[2]!.z,
  );
  r.copy(mappedToCenter).applyQuaternion(turn).multiplyScalar(scale);
  const fixedPoint = opening.center.clone().sub(r).applyMatrix3(a.invert());

  const windowPlane = new Plane().setFromNormalAndCoplanarPoint(inward, opening.center);
  const stepTurn = new Quaternion();
  const point = new Vector3();

  const applyMapPowerToPoint = (source: Vector3, power: number, target: Vector3): Vector3 => {
    stepTurn.setFromAxisAngle(UP, yaw * power);
    return target.copy(source).sub(fixedPoint).applyQuaternion(stepTurn).multiplyScalar(scale ** power).add(fixedPoint);
  };

  return {
    scale,
    yaw,
    fixedPoint,
    windowPlane,
    applyMapPowerToPose(source, power, target) {
      applyMapPowerToPoint(source.position, power, target.position);
      stepTurn.setFromAxisAngle(UP, yaw * power);
      target.quaternion.multiplyQuaternions(stepTurn, source.quaternion);
      return target;
    },
    applyMapPowerToPlane(source, power, target) {
      source.coplanarPoint(point);
      applyMapPowerToPoint(point, power, point);
      stepTurn.setFromAxisAngle(UP, yaw * power);
      const normal = source.normal.clone().applyQuaternion(stepTurn);
      return target.setFromNormalAndCoplanarPoint(normal, point);
    },
  };
}
