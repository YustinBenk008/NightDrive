import { describe, it, expect } from 'vitest';
import { computeSteerAngle } from '@/vehicle/SteeringSystem';

const MAX_STEER = 0.6;
const HIGH_SPEED_STEER = 0.2;
const REDUCTION_SPEED = 20;

describe('computeSteerAngle', () => {
  it('should be zero for zero input', () => {
    expect(computeSteerAngle(0, MAX_STEER, HIGH_SPEED_STEER, 0, REDUCTION_SPEED)).toBe(0);
  });

  it('should use the full lock at low speed', () => {
    const angle = computeSteerAngle(1, MAX_STEER, HIGH_SPEED_STEER, 0, REDUCTION_SPEED);
    expect(angle).toBeCloseTo(MAX_STEER, 6);
  });

  it('should use the reduced lock at/above reduction speed', () => {
    const angle = computeSteerAngle(1, MAX_STEER, HIGH_SPEED_STEER, 20, REDUCTION_SPEED);
    expect(angle).toBeCloseTo(HIGH_SPEED_STEER, 6);
  });

  it('should interpolate between the two limits', () => {
    const angle = computeSteerAngle(1, MAX_STEER, HIGH_SPEED_STEER, 10, REDUCTION_SPEED);
    expect(angle).toBeCloseTo((MAX_STEER + HIGH_SPEED_STEER) / 2, 6);
  });

  it('should respect the input sign and magnitude', () => {
    const left = computeSteerAngle(-0.5, MAX_STEER, HIGH_SPEED_STEER, 0, REDUCTION_SPEED);
    expect(left).toBeCloseTo(-MAX_STEER * 0.5, 6);
  });
});
