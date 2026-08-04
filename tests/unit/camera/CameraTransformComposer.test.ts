import { describe, expect, it } from 'vitest';
import { composeQuaternionData, normalizeQuaternionData } from '@/camera/CameraMath';
import {
  composeDriverCameraTransform,
  createCameraTransform,
} from '@/camera/CameraTransformComposer';
import type { CameraTransform } from '@/camera/CameraTransformComposer';
import type { HeadLookState } from '@/camera/HeadLookController';
import type { CameraMotionState } from '@/camera/CameraMotionController';
import type { CameraShakeState } from '@/camera/CameraShakeController';

const IDENTITY = { x: 0, y: 0, z: 0, w: 1 };

const zeroLook: HeadLookState = {
  currentYaw: 0,
  currentPitch: 0,
  targetYaw: 0,
  targetPitch: 0,
  recentring: false,
  activelyLooking: false,
};

const zeroMotion: CameraMotionState = {
  accelerationPitch: 0,
  brakingPitch: 0,
  roll: 0,
  verticalOffset: 0,
  longitudinalOffset: 0,
  pitchOffset: 0,
  rollOffset: 0,
  fov: 1.12,
  magnitude: 0,
};

const zeroShake: CameraShakeState = {
  position: { x: 0, y: 0, z: 0 },
  rotation: { x: 0, y: 0, z: 0 },
  magnitude: 0,
};

const identityBase = { position: { x: 0, y: 0, z: 0 }, rotation: IDENTITY };
const identitySeat = { position: { x: 0, y: 0, z: 0 }, rotation: IDENTITY };

function yawQuat(yaw: number): { x: number; y: number; z: number; w: number } {
  return { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
}

function pitchUpQuat(pitch: number): { x: number; y: number; z: number; w: number } {
  return { x: -Math.sin(pitch / 2), y: 0, z: 0, w: Math.cos(pitch / 2) };
}

/** Rotates a vector by an (assumed normalized) quaternion for test assertions. */
function rotateVector(
  q: { x: number; y: number; z: number; w: number },
  v: { x: number; y: number; z: number },
): { x: number; y: number; z: number } {
  return {
    x:
      (1 - 2 * (q.y * q.y + q.z * q.z)) * v.x +
      2 * (q.x * q.y - q.w * q.z) * v.y +
      2 * (q.x * q.z + q.w * q.y) * v.z,
    y:
      2 * (q.x * q.y + q.w * q.z) * v.x +
      (1 - 2 * (q.x * q.x + q.z * q.z)) * v.y +
      2 * (q.y * q.z - q.w * q.x) * v.z,
    z:
      2 * (q.x * q.z - q.w * q.y) * v.x +
      2 * (q.y * q.z + q.w * q.x) * v.y +
      (1 - 2 * (q.x * q.x + q.y * q.y)) * v.z,
  };
}

describe('composeDriverCameraTransform — Step 4', () => {
  it('maps an identity base plus seat to the seat world position and orientation', () => {
    const out = createCameraTransform();
    composeDriverCameraTransform(
      identityBase,
      { position: { x: 0.32, y: 0.82, z: 0.56 }, rotation: IDENTITY },
      zeroLook,
      zeroMotion,
      zeroShake,
      out,
    );
    expect(out.position.x).toBe(0.32);
    expect(out.position.y).toBe(0.82);
    expect(out.position.z).toBe(0.56);
    expect(out.rotation.x).toBe(0);
    expect(out.rotation.y).toBe(0);
    expect(out.rotation.z).toBe(0);
    expect(out.rotation.w).toBe(1);
  });

  it('applies the seat offset in the base rotation frame', () => {
    const out = createCameraTransform();
    composeDriverCameraTransform(
      { position: { x: 1, y: 2, z: 3 }, rotation: yawQuat(Math.PI / 2) },
      { position: { x: 0, y: 0, z: 1 }, rotation: IDENTITY },
      zeroLook,
      zeroMotion,
      zeroShake,
      out,
    );
    expect(out.position.x).toBeCloseTo(2, 10);
    expect(out.position.y).toBeCloseTo(2, 10);
    expect(out.position.z).toBeCloseTo(3, 10);
  });

  it('preserves a non-identity seat rotation over an identity base', () => {
    const out = createCameraTransform();
    composeDriverCameraTransform(
      identityBase,
      { position: { x: 0, y: 1, z: 0 }, rotation: yawQuat(Math.PI / 2) },
      zeroLook,
      zeroMotion,
      zeroShake,
      out,
    );
    expect(out.position.x).toBe(0);
    expect(out.position.y).toBe(1);
    expect(out.position.z).toBe(0);
    expect(out.rotation.y).toBeCloseTo(Math.sin(Math.PI / 4), 12);
    expect(out.rotation.w).toBeCloseTo(Math.cos(Math.PI / 4), 12);
  });

  it('yaws around the up axis and leaves the up vector untouched', () => {
    const out = createCameraTransform();
    composeDriverCameraTransform(
      identityBase,
      identitySeat,
      { ...zeroLook, currentYaw: Math.PI / 2 },
      zeroMotion,
      zeroShake,
      out,
    );
    const forward = rotateVector(out.rotation, { x: 0, y: 0, z: 1 });
    const up = rotateVector(out.rotation, { x: 0, y: 1, z: 0 });
    expect(forward.x).toBeCloseTo(1, 10);
    expect(forward.y).toBeCloseTo(0, 10);
    expect(forward.z).toBeCloseTo(0, 10);
    expect(up.y).toBeCloseTo(1, 10);
  });

  it('pitches up around the right axis and leaves the right vector untouched', () => {
    const out = createCameraTransform();
    composeDriverCameraTransform(
      identityBase,
      identitySeat,
      { ...zeroLook, currentPitch: Math.PI / 2 },
      zeroMotion,
      zeroShake,
      out,
    );
    const forward = rotateVector(out.rotation, { x: 0, y: 0, z: 1 });
    const right = rotateVector(out.rotation, { x: 1, y: 0, z: 0 });
    expect(forward.x).toBeCloseTo(0, 10);
    expect(forward.y).toBeCloseTo(1, 10);
    expect(forward.z).toBeCloseTo(0, 10);
    expect(right.x).toBeCloseTo(1, 10);
  });

  it('composes yaw then pitch in the documented order', () => {
    const out = createCameraTransform();
    composeDriverCameraTransform(
      identityBase,
      identitySeat,
      { ...zeroLook, currentYaw: Math.PI / 2, currentPitch: Math.PI / 4 },
      zeroMotion,
      zeroShake,
      out,
    );
    const expected = normalizeQuaternionData(
      composeQuaternionData(yawQuat(Math.PI / 2), pitchUpQuat(Math.PI / 4)),
    );
    expect(out.rotation.x).toBeCloseTo(expected.x, 12);
    expect(out.rotation.y).toBeCloseTo(expected.y, 12);
    expect(out.rotation.z).toBeCloseTo(expected.z, 12);
    expect(out.rotation.w).toBeCloseTo(expected.w, 12);
    const forward = rotateVector(out.rotation, { x: 0, y: 0, z: 1 });
    expect(forward.x).toBeCloseTo(Math.SQRT1_2, 10);
    expect(forward.y).toBeCloseTo(Math.SQRT1_2, 10);
    expect(forward.z).toBeCloseTo(0, 10);
  });

  it('applies motion pitch offsets around the pitch axis', () => {
    const out = createCameraTransform();
    composeDriverCameraTransform(
      identityBase,
      identitySeat,
      zeroLook,
      { ...zeroMotion, pitchOffset: 0.2 },
      zeroShake,
      out,
    );
    expect(out.rotation.x).toBeCloseTo(-Math.sin(0.1), 12);
    expect(out.rotation.y).toBeCloseTo(0, 12);
    expect(out.rotation.z).toBeCloseTo(0, 12);
    expect(out.rotation.w).toBeCloseTo(Math.cos(0.1), 12);
  });

  it('applies motion roll offsets around the roll axis', () => {
    const out = createCameraTransform();
    composeDriverCameraTransform(
      identityBase,
      identitySeat,
      zeroLook,
      { ...zeroMotion, rollOffset: 0.2 },
      zeroShake,
      out,
    );
    expect(out.rotation.x).toBeCloseTo(0, 12);
    expect(out.rotation.y).toBeCloseTo(0, 12);
    expect(out.rotation.z).toBeCloseTo(Math.sin(0.1), 12);
    expect(out.rotation.w).toBeCloseTo(Math.cos(0.1), 12);
  });

  it('applies motion position offsets on the vertical and longitudinal axes', () => {
    const out = createCameraTransform();
    composeDriverCameraTransform(
      identityBase,
      identitySeat,
      zeroLook,
      { ...zeroMotion, verticalOffset: 0.05, longitudinalOffset: -0.02 },
      zeroShake,
      out,
    );
    expect(out.position.x).toBe(0);
    expect(out.position.y).toBeCloseTo(0.05, 12);
    expect(out.position.z).toBeCloseTo(-0.02, 12);
  });

  it('applies shake position offsets in the final camera-local frame', () => {
    const out = createCameraTransform();
    composeDriverCameraTransform(
      identityBase,
      identitySeat,
      zeroLook,
      zeroMotion,
      { position: { x: 0.01, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, magnitude: 1 },
      out,
    );
    expect(out.position.x).toBeCloseTo(0.01, 12);
    expect(out.position.y).toBeCloseTo(0, 12);
    expect(out.position.z).toBeCloseTo(0, 12);

    const yawed = createCameraTransform();
    composeDriverCameraTransform(
      identityBase,
      identitySeat,
      { ...zeroLook, currentYaw: Math.PI / 2 },
      zeroMotion,
      { position: { x: 0.01, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, magnitude: 1 },
      yawed,
    );
    expect(yawed.position.x).toBeCloseTo(0, 12);
    expect(yawed.position.y).toBeCloseTo(0, 12);
    expect(yawed.position.z).toBeCloseTo(-0.01, 12);
  });

  it('applies shake rotation offsets as small rotations', () => {
    const out = createCameraTransform();
    composeDriverCameraTransform(
      identityBase,
      identitySeat,
      zeroLook,
      zeroMotion,
      { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0.05, y: 0, z: 0 }, magnitude: 1 },
      out,
    );
    expect(out.rotation.x).toBeCloseTo(-Math.sin(0.025), 12);
    expect(out.rotation.y).toBeCloseTo(0, 12);
    expect(out.rotation.z).toBeCloseTo(0, 12);
    expect(out.rotation.w).toBeCloseTo(Math.cos(0.025), 12);
  });

  it('stays normalized under a rich combination of every channel', () => {
    const out = createCameraTransform();
    composeDriverCameraTransform(
      { position: { x: 2, y: 1, z: 0 }, rotation: yawQuat(0.5) },
      { position: { x: 0.3, y: 0.8, z: 0.5 }, rotation: pitchUpQuat(0.1) },
      { ...zeroLook, currentYaw: 0.4, currentPitch: 0.2 },
      {
        ...zeroMotion,
        pitchOffset: 0.05,
        rollOffset: 0.06,
        verticalOffset: 0.04,
        longitudinalOffset: -0.01,
      },
      {
        position: { x: 0.002, y: 0.001, z: 0.003 },
        rotation: { x: 0.01, y: -0.02, z: 0.015 },
        magnitude: 1,
      },
      out,
    );
    const norm = Math.hypot(out.rotation.x, out.rotation.y, out.rotation.z, out.rotation.w);
    expect(norm).toBeCloseTo(1, 10);
    expect(Number.isFinite(out.position.x)).toBe(true);
    expect(Number.isFinite(out.position.y)).toBe(true);
    expect(Number.isFinite(out.position.z)).toBe(true);
  });

  it('writes into the pre-allocated out object and returns it', () => {
    const out = createCameraTransform();
    const result: CameraTransform = composeDriverCameraTransform(
      identityBase,
      { position: { x: 0.5, y: 0, z: 0 }, rotation: IDENTITY },
      zeroLook,
      zeroMotion,
      zeroShake,
      out,
    );
    expect(result).toBe(out);
    expect(out.position.x).toBe(0.5);

    composeDriverCameraTransform(
      identityBase,
      { position: { x: 9, y: 9, z: 9 }, rotation: IDENTITY },
      zeroLook,
      zeroMotion,
      zeroShake,
      out,
    );
    expect(out.position.x).toBe(9);
    expect(out.position.y).toBe(9);
    expect(out.position.z).toBe(9);
  });
});
