import { describe, it, expect } from 'vitest';
import { computeSuspensionForce } from '@/vehicle/SuspensionSystem';

const PARAMS = {
  springStrength: 55000,
  dampingCompression: 4500,
  dampingRelaxation: 3500,
};
const TRAVEL = 0.2;

describe('computeSuspensionForce', () => {
  it('should be zero when the spring is fully extended', () => {
    expect(computeSuspensionForce(PARAMS, 0, 0, TRAVEL)).toBe(0);
  });

  it('should scale with compression and stiffness', () => {
    const f = computeSuspensionForce(PARAMS, 0.5, 0, TRAVEL);
    expect(f).toBeCloseTo(55000 * 0.5 * TRAVEL, 6);
  });

  it('should add damping while compressing', () => {
    const f = computeSuspensionForce(PARAMS, 0.5, 2, TRAVEL);
    expect(f).toBeCloseTo(55000 * 0.5 * TRAVEL + 4500 * 2, 6);
  });

  it('should use relaxation damping while extending', () => {
    const f = computeSuspensionForce(PARAMS, 0.5, -2, TRAVEL);
    expect(f).toBeCloseTo(55000 * 0.5 * TRAVEL + 3500 * -2, 6);
  });

  it('should oppose fast extension with a negative force', () => {
    const f = computeSuspensionForce(PARAMS, 0, -10, TRAVEL);
    expect(f).toBeLessThan(0);
  });
});
