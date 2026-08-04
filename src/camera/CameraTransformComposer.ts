import { composeQuaternionData, normalizeQuaternionData } from '@/camera/CameraMath';
import type { QuaternionData } from '@/camera/CameraMath';
import type { CameraVector3 } from '@/config/cameraConfig';
import type { HeadLookState } from '@/camera/HeadLookController';
import type { CameraMotionState } from '@/camera/CameraMotionController';
import type { CameraShakeState } from '@/camera/CameraShakeController';

/** Camera position in metres, +x right, +y up, +z forward. Mutable by design. */
export interface MutableVector3 {
  x: number;
  y: number;
  z: number;
}

/** World transform of the visual root (chassis) that the camera rides on. */
export interface CameraBaseTransform {
  readonly position: CameraVector3;
  readonly rotation: QuaternionData;
}

/** Local camera anchor inside the vehicle (the driver seat). */
export interface SeatAnchor {
  readonly position: CameraVector3;
  readonly rotation: QuaternionData;
}

/**
 * Composed driver-camera transform. `position` is a mutable working vector and
 * `rotation` a normalized quaternion (forward is +z), written into a
 * pre-allocated `CameraTransform` to keep frame updates allocation-free.
 */
export interface CameraTransform {
  position: MutableVector3;
  rotation: QuaternionData;
}

/** Zeroed, identity CameraTransform for pre-allocating the composition target. */
export function createCameraTransform(): CameraTransform {
  return { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } };
}

/**
 * Module-scoped working buffers. The composer is synchronous and called once
 * per frame, so sharing these avoids per-frame allocation entirely.
 */
const quat0: QuaternionData = { x: 0, y: 0, z: 0, w: 1 };
const quat1: QuaternionData = { x: 0, y: 0, z: 0, w: 1 };
const quat2: QuaternionData = { x: 0, y: 0, z: 0, w: 1 };
const vec0: MutableVector3 = { x: 0, y: 0, z: 0 };
const vec1: MutableVector3 = { x: 0, y: 0, z: 0 };
const vec2: MutableVector3 = { x: 0, y: 0, z: 0 };
/** Scratch quaternions used only by `buildShakeRotation`; kept separate so the
 * helper never clobbers the main composition chain's live buffers. */
const scratchA: QuaternionData = { x: 0, y: 0, z: 0, w: 1 };
const scratchB: QuaternionData = { x: 0, y: 0, z: 0, w: 1 };

/** Writes an axis-angle rotation into `out` (axis normalized by the caller). */
function setAxisAngle(
  out: QuaternionData,
  axisX: number,
  axisY: number,
  axisZ: number,
  angleRad: number,
): QuaternionData {
  const half = angleRad / 2;
  const sine = Math.sin(half);
  out.x = axisX * sine;
  out.y = axisY * sine;
  out.z = axisZ * sine;
  out.w = Math.cos(half);
  return out;
}

/**
 * Rotates `input` by the (assumed normalized) quaternion `q` into `out` using
 * the rotation-matrix formula, so no quaternion multiplication is performed
 * here. All quaternion multiplication lives in `composeQuaternionData`.
 */
function rotateVector(
  q: Readonly<QuaternionData>,
  input: Readonly<CameraVector3>,
  out: MutableVector3,
): MutableVector3 {
  const { x, y, z, w } = q;
  const vx = input.x;
  const vy = input.y;
  const vz = input.z;
  out.x = (1 - 2 * (y * y + z * z)) * vx + 2 * (x * y - w * z) * vy + 2 * (x * z + w * y) * vz;
  out.y = 2 * (x * y + w * z) * vx + (1 - 2 * (x * x + z * z)) * vy + 2 * (y * z - w * x) * vz;
  out.z = 2 * (x * z - w * y) * vx + 2 * (y * z + w * x) * vy + (1 - 2 * (x * x + y * y)) * vz;
  return out;
}

/**
 * Builds the small-angle shake rotation quaternion into `out`. `rotation` holds
 * pitch (x), yaw (y), and roll (z) offsets in radians; composition order is
 * irrelevant at these amplitudes and is documented as pitch, then yaw, then
 * roll, applied in the camera-local frame.
 */
function buildShakeRotation(
  rotation: Readonly<{ x: number; y: number; z: number }>,
  out: QuaternionData,
): QuaternionData {
  setAxisAngle(scratchA, -1, 0, 0, rotation.x);
  setAxisAngle(scratchB, 0, 1, 0, rotation.y);
  composeQuaternionData(scratchA, scratchB, out);
  setAxisAngle(scratchA, 0, 0, 1, rotation.z);
  composeQuaternionData(out, scratchA, out);
  return out;
}

/**
 * Composes the driver-camera transform in a fixed order: base position and
 * rotation, then the seat's local offset and rotation, then head yaw and pitch
 * (yaw around up first, then pitch around right — no roll from the mouse), then
 * secondary-motion pitch and roll offsets, then shake. Motion position offsets
 * (vertical and longitudinal) and shake position offsets are applied in the
 * final camera-local frame. The result is written into `out` (pre-allocated)
 * and returned; `out.rotation` is always normalized.
 */
export function composeDriverCameraTransform(
  base: CameraBaseTransform,
  seat: SeatAnchor,
  look: HeadLookState,
  motion: CameraMotionState,
  shake: CameraShakeState,
  out: CameraTransform,
): CameraTransform {
  // Rotation: base * seat * yaw * pitch * motionPitch * motionRoll * shake.
  composeQuaternionData(base.rotation, seat.rotation, quat0);
  setAxisAngle(quat1, 0, 1, 0, look.currentYaw);
  composeQuaternionData(quat0, quat1, quat2);
  setAxisAngle(quat1, -1, 0, 0, look.currentPitch);
  composeQuaternionData(quat2, quat1, quat0);
  setAxisAngle(quat1, -1, 0, 0, motion.pitchOffset);
  composeQuaternionData(quat0, quat1, quat2);
  setAxisAngle(quat1, 0, 0, 1, motion.rollOffset);
  composeQuaternionData(quat2, quat1, quat0);
  buildShakeRotation(shake.rotation, quat1);
  composeQuaternionData(quat0, quat1, quat2);
  normalizeQuaternionData(quat2, out.rotation);

  // Position: base + seat offset in the base frame + motion and shake offsets
  // rotated by the final orientation (camera-local frame).
  normalizeQuaternionData(base.rotation, quat0);
  rotateVector(quat0, seat.position, vec0);

  vec2.x = 0;
  vec2.y = motion.verticalOffset;
  vec2.z = motion.longitudinalOffset;
  rotateVector(out.rotation, vec2, vec1);
  rotateVector(out.rotation, shake.position, vec2);

  out.position.x = base.position.x + vec0.x + vec1.x + vec2.x;
  out.position.y = base.position.y + vec0.y + vec1.y + vec2.y;
  out.position.z = base.position.z + vec0.z + vec1.z + vec2.z;
  return out;
}
