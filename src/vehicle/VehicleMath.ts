// ──────────────────────────────────────────────
// Module-scoped cache vectors to avoid allocations
// ──────────────────────────────────────────────
const _fwd = { x: 0, y: 0, z: 0 };
const _right = { x: 0, y: 0, z: 0 };
const _up = { x: 0, y: 1, z: 0 };

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface Quat {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
}

export interface LocalBasis {
  readonly forward: Vec3;
  readonly right: Vec3;
  readonly up: Vec3;
}

/**
 * Computes local forward, right, and up vectors from a unit quaternion
 * representing the rigid-body orientation.
 */
export function computeLocalVectors(rot: Quat): LocalBasis {
  const { x: qx, y: qy, z: qz, w: qw } = rot;

  _fwd.x = 2 * (qx * qz + qy * qw);
  _fwd.y = 2 * (qy * qz - qx * qw);
  _fwd.z = 1 - 2 * (qx * qx + qy * qy);

  _right.x = 1 - 2 * (qy * qy + qz * qz);
  _right.y = 2 * (qx * qy + qz * qw);
  _right.z = 2 * (qx * qz - qy * qw);

  _up.x = 2 * (qx * qy - qz * qw);
  _up.y = 1 - 2 * (qx * qx + qz * qz);
  _up.z = 2 * (qy * qz + qx * qw);

  return { forward: _fwd, right: _right, up: _up };
}

/**
 * Transforms a local-space offset to world-space using the body
 * orientation quaternion.
 *
 * Convention:
 *   local.z  →  forward
 *   local.x  →  right
 *   local.y  →  up
 */
export function transformLocalToWorld(local: Vec3, rot: Quat): Vec3 {
  const bases = computeLocalVectors(rot);
  return {
    x: bases.forward.x * local.z + bases.right.x * local.x + bases.up.x * local.y,
    y: bases.forward.y * local.z + bases.right.y * local.x + bases.up.y * local.y,
    z: bases.forward.z * local.z + bases.right.z * local.x + bases.up.z * local.y,
  };
}

/**
 * Computes the linear velocity of a point rigidly-attached to a body
 * given the body's linear and angular velocities (both in world space).
 *
 *   v_point = v_lin + ω × offset_from_center_of_mass
 */
export function pointVelocity(linvel: Vec3, angvel: Vec3, offsetFromCenterOfMass: Vec3): Vec3 {
  const crossX = angvel.y * offsetFromCenterOfMass.z - angvel.z * offsetFromCenterOfMass.y;
  const crossY = angvel.z * offsetFromCenterOfMass.x - angvel.x * offsetFromCenterOfMass.z;
  const crossZ = angvel.x * offsetFromCenterOfMass.y - angvel.y * offsetFromCenterOfMass.x;

  return {
    x: linvel.x + crossX,
    y: linvel.y + crossY,
    z: linvel.z + crossZ,
  };
}

/**
 * Clamps a value between `min` and `max` (inclusive).
 */
export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Dot product of two vectors.
 */
export function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

/**
 * Adds two vectors (returns a new object).
 */
export function addVec(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

/**
 * Scales a vector by a scalar (returns a new object).
 */
export function scaleVec(v: Vec3, s: number): Vec3 {
  return { x: v.x * s, y: v.y * s, z: v.z * s };
}

/**
 * Moves `current` towards `target` by at most `step`.
 * Reaches `target` exactly when the remaining delta is ≤ |step|.
 */
export function moveToward(current: number, target: number, step: number): number {
  const diff = target - current;
  if (Math.abs(diff) <= step) return target;
  return current + Math.sign(diff) * step;
}
