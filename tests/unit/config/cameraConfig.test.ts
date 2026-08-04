import { describe, expect, it } from 'vitest';
import {
  defaultCameraAccessibility,
  defaultCameraConfig,
  validateCameraConfig,
} from '@/config/cameraConfig';

describe('cameraConfig', () => {
  it('provides a valid driver camera baseline with its required limits', () => {
    expect(() => validateCameraConfig(defaultCameraConfig)).not.toThrow();
    expect(defaultCameraConfig.seat.position).toEqual({ x: -0.32, y: 0.82, z: 0.56 });
    expect(defaultCameraConfig.fov).toBeGreaterThan(0);
    expect(defaultCameraConfig.yawLimitLeftDeg).toBe(110);
    expect(defaultCameraConfig.yawLimitRightDeg).toBe(110);
    expect(defaultCameraConfig.pitchLimitUpDeg).toBe(50);
    expect(defaultCameraConfig.pitchLimitDownDeg).toBe(42);
    expect(defaultCameraConfig.minZ).toBe(0.08);
    expect(defaultCameraConfig.maxZ).toBeGreaterThan(defaultCameraConfig.minZ);
    expect(defaultCameraAccessibility).toEqual({
      reducedMotion: false,
      motionIntensity: 1,
      vibrationEnabled: true,
      dynamicFovEnabled: true,
    });
  });

  it('fails fast for invalid accessibility, motion, and clipping overrides', () => {
    expect(() =>
      validateCameraConfig(
        { ...defaultCameraConfig, minZ: 2, maxZ: 1 },
        { ...defaultCameraAccessibility, motionIntensity: 1.01 },
      ),
    ).toThrow();
    expect(() =>
      validateCameraConfig({
        ...defaultCameraConfig,
        lookSensitivity: Number.NaN,
      }),
    ).toThrow();
    expect(() =>
      validateCameraConfig({
        ...defaultCameraConfig,
        motion: { ...defaultCameraConfig.motion, pitchStrength: -0.01 },
      }),
    ).toThrow();
  });
});
