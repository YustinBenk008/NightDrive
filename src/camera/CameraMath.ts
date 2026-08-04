/**
 * Clamps a finite number, substituting `fallback` when the input is invalid.
 * Non-finite bounds become zero, inverted finite bounds are reordered, and a
 * non-finite fallback becomes the normalized lower bound. This guarantees a
 * finite result even when upstream tuning data is malformed.
 */
export function clampFinite(value: number, min: number, max: number, fallback = min): number {
  const firstBound = Number.isFinite(min) ? min : 0;
  const secondBound = Number.isFinite(max) ? max : 0;
  const lowerBound = Math.min(firstBound, secondBound);
  const upperBound = Math.max(firstBound, secondBound);
  const safeFallback = Number.isFinite(fallback) ? fallback : lowerBound;
  const safeValue = Number.isFinite(value) ? value : safeFallback;
  return Math.min(Math.max(safeValue, lowerBound), upperBound);
}

/**
 * Converts a response rate into a frame-rate-independent interpolation alpha.
 * Delta time is capped to prevent a stalled frame from causing a visual snap.
 */
export function dampingAlpha(response: number, deltaSeconds: number): number {
  const safeResponse = Number.isFinite(response) && response > 0 ? response : 0;
  const clampedDelta = clampFinite(deltaSeconds, 0, 0.1, 0);
  return 1 - Math.exp(-safeResponse * clampedDelta);
}

/** Smooths a scalar toward a target using exponential, no-overshoot damping. */
export function dampScalar(
  current: number,
  target: number,
  response: number,
  deltaSeconds: number,
): number {
  const safeTarget = Number.isFinite(target) ? target : Number.isFinite(current) ? current : 0;
  const safeCurrent = Number.isFinite(current) ? current : safeTarget;
  return safeCurrent + (safeTarget - safeCurrent) * dampingAlpha(response, deltaSeconds);
}

/** Alias with movement-oriented wording for camera controller update code. */
export function moveTowardExp(
  current: number,
  target: number,
  response: number,
  deltaSeconds: number,
): number {
  return dampScalar(current, target, response, deltaSeconds);
}

/** Plain quaternion data so this module remains independent of Babylon and WebGL. */
export interface QuaternionData {
  x: number;
  y: number;
  z: number;
  w: number;
}

function setIdentity(out: QuaternionData): QuaternionData {
  out.x = 0;
  out.y = 0;
  out.z = 0;
  out.w = 1;
  return out;
}

/**
 * Normalizes a quaternion into `out`. Supplying `out` avoids allocations in
 * frame update paths; omitted output is convenient for one-off setup work.
 */
export function normalizeQuaternionData(
  input: Readonly<QuaternionData>,
  out: QuaternionData = { x: 0, y: 0, z: 0, w: 1 },
): QuaternionData {
  if (
    !Number.isFinite(input.x) ||
    !Number.isFinite(input.y) ||
    !Number.isFinite(input.z) ||
    !Number.isFinite(input.w)
  ) {
    return setIdentity(out);
  }
  const lengthSquared =
    input.x * input.x + input.y * input.y + input.z * input.z + input.w * input.w;
  if (!Number.isFinite(lengthSquared) || lengthSquared <= Number.EPSILON) return setIdentity(out);

  const inverseLength = 1 / Math.sqrt(lengthSquared);
  out.x = input.x * inverseLength;
  out.y = input.y * inverseLength;
  out.z = input.z * inverseLength;
  out.w = input.w * inverseLength;
  return out;
}

/**
 * Composes two rotations as `first × second` into `out`. Inputs and output
 * are plain data, with no renderer or engine objects involved.
 */
export function composeQuaternionData(
  first: Readonly<QuaternionData>,
  second: Readonly<QuaternionData>,
  out: QuaternionData = { x: 0, y: 0, z: 0, w: 1 },
): QuaternionData {
  const firstLengthSquared =
    first.x * first.x + first.y * first.y + first.z * first.z + first.w * first.w;
  const secondLengthSquared =
    second.x * second.x + second.y * second.y + second.z * second.z + second.w * second.w;
  if (
    !Number.isFinite(firstLengthSquared) ||
    !Number.isFinite(secondLengthSquared) ||
    firstLengthSquared <= Number.EPSILON ||
    secondLengthSquared <= Number.EPSILON
  ) {
    return setIdentity(out);
  }

  const firstScale = 1 / Math.sqrt(firstLengthSquared);
  const secondScale = 1 / Math.sqrt(secondLengthSquared);
  const ax = first.x * firstScale;
  const ay = first.y * firstScale;
  const az = first.z * firstScale;
  const aw = first.w * firstScale;
  const bx = second.x * secondScale;
  const by = second.y * secondScale;
  const bz = second.z * secondScale;
  const bw = second.w * secondScale;

  out.x = aw * bx + ax * bw + ay * bz - az * by;
  out.y = aw * by - ax * bz + ay * bw + az * bx;
  out.z = aw * bz + ax * by - ay * bx + az * bw;
  out.w = aw * bw - ax * bx - ay * by - az * bz;
  return out;
}
