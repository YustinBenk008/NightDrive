import { describe, it, expect } from 'vitest';
import { computeSteeringWheelTarget } from '@/rendering/vehicle/SteeringWheelMath';

/**
 * SteeringWheelMath — maps vehicle steering angle to wheel rotation.
 *
 * Formula: target = clamp(processedAngle × ratio, -maxAngle, +maxAngle)
 * where processedAngle is in degrees (from VehicleMotionState.steeringAngle).
 */

const DEFAULT_RATIO = 15.5;
const DEFAULT_MAX_DEG = 450;

describe('computeSteeringWheelTarget', () => {
  it('returns 0 for zero input', () => {
    expect(computeSteeringWheelTarget(0, DEFAULT_RATIO, DEFAULT_MAX_DEG)).toBe(0);
  });

  it('scales positive input by ratio', () => {
    // 10° × 15.5 = 155°
    const result = computeSteeringWheelTarget(10, DEFAULT_RATIO, DEFAULT_MAX_DEG);
    expect(result).toBeCloseTo(155, 5);
  });

  it('scales negative input by ratio', () => {
    // -10° × 15.5 = -155°
    const result = computeSteeringWheelTarget(-10, DEFAULT_RATIO, DEFAULT_MAX_DEG);
    expect(result).toBeCloseTo(-155, 5);
  });

  it('clamps to +maxAngle when result exceeds positive limit', () => {
    // 40° × 15.5 = 620° → clamped to 450°
    const result = computeSteeringWheelTarget(40, DEFAULT_RATIO, DEFAULT_MAX_DEG);
    expect(result).toBe(DEFAULT_MAX_DEG);
  });

  it('clamps to -maxAngle when result exceeds negative limit', () => {
    // -40° × 15.5 = -620° → clamped to -450°
    const result = computeSteeringWheelTarget(-40, DEFAULT_RATIO, DEFAULT_MAX_DEG);
    expect(result).toBe(-DEFAULT_MAX_DEG);
  });

  it('returns exact max when input × ratio equals maxAngle', () => {
    // 450 / 15.5 ≈ 29.032°
    const boundaryInput = DEFAULT_MAX_DEG / DEFAULT_RATIO;
    const result = computeSteeringWheelTarget(boundaryInput, DEFAULT_RATIO, DEFAULT_MAX_DEG);
    expect(result).toBeCloseTo(DEFAULT_MAX_DEG, 5);
  });

  it('returns exact -maxAngle when input × ratio equals -maxAngle', () => {
    const boundaryInput = -DEFAULT_MAX_DEG / DEFAULT_RATIO;
    const result = computeSteeringWheelTarget(boundaryInput, DEFAULT_RATIO, DEFAULT_MAX_DEG);
    expect(result).toBeCloseTo(-DEFAULT_MAX_DEG, 5);
  });

  it('handles ratio = 1 (identity mapping)', () => {
    const result = computeSteeringWheelTarget(30, 1, 360);
    expect(result).toBe(30);
  });

  it('handles very small ratio', () => {
    const result = computeSteeringWheelTarget(100, 0.5, 450);
    expect(result).toBe(50);
  });

  it('handles negative maxAngle defensively (returns 0)', () => {
    // Negative maxAngle is invalid; safeMax becomes 0 → everything clamps to 0
    const result = computeSteeringWheelTarget(10, DEFAULT_RATIO, -DEFAULT_MAX_DEG);
    expect(result).toBe(0);
  });

  it('result is always finite for finite inputs', () => {
    const cases = [0, 10, -10, 100, -100, 0.001, -0.001];
    for (const input of cases) {
      const result = computeSteeringWheelTarget(input, DEFAULT_RATIO, DEFAULT_MAX_DEG);
      expect(Number.isFinite(result), `result for input ${input} should be finite`).toBe(true);
    }
  });
});
