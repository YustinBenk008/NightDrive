import { describe, it, expect } from 'vitest';
import { buildCameraDebugMetrics } from '@/debug/CameraDebugMetrics';
import type { DriverCameraMetrics } from '@/camera/DriverCameraController';

/**
 * Pure formatting tests for CameraDebugMetrics.  No WebGL — just verifies
 * the string output of `buildCameraDebugMetrics` against known inputs.
 */

function baseMetrics(overrides: Partial<DriverCameraMetrics> = {}): DriverCameraMetrics {
  return {
    mode: 'driver',
    currentYaw: 0,
    targetYaw: 0,
    currentPitch: 0,
    targetPitch: 0,
    seatPosition: { x: -0.32, y: 0.82, z: 0.56 },
    seatRotation: { x: 0, y: 0, z: 0, w: 1 },
    accelerationPitch: 0,
    brakingPitch: 0,
    curveRoll: 0,
    shakeMagnitude: 0,
    fov: 1.12,
    reducedMotion: false,
    vibrationEnabled: true,
    motionIntensity: 1,
    dynamicFovEnabled: true,
    smoothingBase: 14,
    smoothingMotion: 10,
    smoothingLook: 20,
    smoothingShake: 24,
    nearClip: 0.08,
    farClip: 500,
    cameraForwardX: 0,
    cameraForwardY: 0,
    cameraForwardZ: 1,
    ...overrides,
  };
}

describe('buildCameraDebugMetrics', () => {
  it('returns a Record<string, string> with all expected keys', () => {
    const result = buildCameraDebugMetrics(baseMetrics());
    const expectedKeys = [
      'cameraMode',
      'pointerLock',
      'currentYaw',
      'targetYaw',
      'currentPitch',
      'targetPitch',
      'seatPos',
      'accelPitch',
      'brakePitch',
      'curveRoll',
      'shakeMag',
      'fov',
      'reducedMotion',
      'vibration',
      'motionIntensity',
      'dynamicFov',
      'smoothBase',
      'smoothMotion',
      'smoothLook',
      'smoothShake',
      'nearClip',
      'farClip',
      'fwd',
    ];
    expect(Object.keys(result).sort()).toEqual(expectedKeys.sort());
  });

  it('formats cameraMode from the metrics', () => {
    expect(buildCameraDebugMetrics(baseMetrics({ mode: 'driver' })).cameraMode).toBe('driver');
    expect(buildCameraDebugMetrics(baseMetrics({ mode: 'chase' })).cameraMode).toBe('chase');
    expect(buildCameraDebugMetrics(baseMetrics({ mode: 'debug' })).cameraMode).toBe('debug');
  });

  it('formats pointerLock from manager metrics', () => {
    const m = baseMetrics();
    expect(buildCameraDebugMetrics(m, { pointerLocked: true }).pointerLock).toBe('locked');
    expect(buildCameraDebugMetrics(m, { pointerLocked: false }).pointerLock).toBe('unlocked');
    expect(buildCameraDebugMetrics(m).pointerLock).toBe('unlocked');
  });

  it('converts angles to degrees with 1 decimal', () => {
    const m = baseMetrics({
      currentYaw: Math.PI / 4,
      targetYaw: -Math.PI / 2,
      currentPitch: 0.1,
      targetPitch: -0.2,
      accelerationPitch: 0.05,
      brakingPitch: -0.03,
      curveRoll: 0.01,
    });
    const result = buildCameraDebugMetrics(m);
    expect(result.currentYaw).toBe('45.0°');
    expect(result.targetYaw).toBe('-90.0°');
    expect(result.currentPitch).toBe('5.7°');
    expect(result.targetPitch).toBe('-11.5°');
    expect(result.accelPitch).toBe('2.9°');
    expect(result.brakePitch).toBe('-1.7°');
    expect(result.curveRoll).toBe('0.6°');
  });

  it('formats FOV in degrees', () => {
    const result = buildCameraDebugMetrics(baseMetrics({ fov: 1.12 }));
    expect(result.fov).toBe('64.2°');
  });

  it('formats seat position as "(x, y, z)"', () => {
    const result = buildCameraDebugMetrics(
      baseMetrics({ seatPosition: { x: -0.32, y: 0.82, z: 0.56 } }),
    );
    expect(result.seatPos).toBe('(-0.32, 0.82, 0.56)');
  });

  it('formats boolean flags as human-readable strings', () => {
    expect(buildCameraDebugMetrics(baseMetrics({ reducedMotion: true })).reducedMotion).toBe('yes');
    expect(buildCameraDebugMetrics(baseMetrics({ reducedMotion: false })).reducedMotion).toBe('no');
    expect(buildCameraDebugMetrics(baseMetrics({ vibrationEnabled: true })).vibration).toBe('on');
    expect(buildCameraDebugMetrics(baseMetrics({ vibrationEnabled: false })).vibration).toBe('off');
    expect(buildCameraDebugMetrics(baseMetrics({ dynamicFovEnabled: true })).dynamicFov).toBe('on');
    expect(buildCameraDebugMetrics(baseMetrics({ dynamicFovEnabled: false })).dynamicFov).toBe(
      'off',
    );
  });

  it('formats motionIntensity with 2 decimals', () => {
    const result = buildCameraDebugMetrics(baseMetrics({ motionIntensity: 0.75 }));
    expect(result.motionIntensity).toBe('0.75');
  });

  it('formats smoothing values as integers', () => {
    const result = buildCameraDebugMetrics(
      baseMetrics({
        smoothingBase: 14,
        smoothingMotion: 10,
        smoothingLook: 20,
        smoothingShake: 24,
      }),
    );
    expect(result.smoothBase).toBe('14');
    expect(result.smoothMotion).toBe('10');
    expect(result.smoothLook).toBe('20');
    expect(result.smoothShake).toBe('24');
  });

  it('formats shake magnitude with 3 decimals', () => {
    const result = buildCameraDebugMetrics(baseMetrics({ shakeMagnitude: 0.001234 }));
    expect(result.shakeMag).toBe('0.001');
  });

  it('formats clip distances', () => {
    const result = buildCameraDebugMetrics(baseMetrics({ nearClip: 0.08, farClip: 500 }));
    expect(result.nearClip).toBe('0.08');
    expect(result.farClip).toBe('500');
  });

  it('formats the world-space forward vector (defaults to +z)', () => {
    const result = buildCameraDebugMetrics(baseMetrics());
    expect(result.fwd).toBe('(0.00, 0.00, 1.00)');
  });

  it('defaults pointerLock to "unlocked" when managerMetrics is undefined', () => {
    const result = buildCameraDebugMetrics(baseMetrics());
    expect(result.pointerLock).toBe('unlocked');
  });

  it('defaults pointerLock to "unlocked" when managerMetrics has no pointerLocked field', () => {
    const result = buildCameraDebugMetrics(baseMetrics(), {});
    expect(result.pointerLock).toBe('unlocked');
  });
});
