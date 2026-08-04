import { describe, it, expect } from 'vitest';
import { speedometerNeedleAngle } from '@/rendering/vehicle/InstrumentMath';

/**
 * InstrumentMath — maps vehicle telemetry to gauge needle angles.
 *
 * Convention: 0 rad = needle at rest (zero position), positive = clockwise.
 * Gauge sweeps from ~−150° (rest) to ~+150° (max), mapped linearly.
 */

const DEFAULT_CONFIG = { minKph: 0, maxKph: 220 } as const;

describe('speedometerNeedleAngle', () => {
  it('returns 0 for zero speed', () => {
    const result = speedometerNeedleAngle(0, DEFAULT_CONFIG);
    expect(result).toBe(0);
  });

  it('returns positive angle for positive speed', () => {
    const result = speedometerNeedleAngle(100, DEFAULT_CONFIG);
    expect(result).toBeGreaterThan(0);
  });

  it('clamps negative speed (reverse) to zero angle', () => {
    const result = speedometerNeedleAngle(-50, DEFAULT_CONFIG);
    expect(result).toBe(0);
  });

  it('returns half the max angle at midpoint speed', () => {
    const midSpeed = (DEFAULT_CONFIG.minKph + DEFAULT_CONFIG.maxKph) / 2; // 110 kph
    const maxAngle = speedometerNeedleAngle(DEFAULT_CONFIG.maxKph, DEFAULT_CONFIG);
    const midAngle = speedometerNeedleAngle(midSpeed, DEFAULT_CONFIG);
    expect(midAngle).toBeCloseTo(maxAngle / 2, 5);
  });

  it('returns the full sweep angle at max speed', () => {
    const result = speedometerNeedleAngle(DEFAULT_CONFIG.maxKph, DEFAULT_CONFIG);
    expect(result).toBeGreaterThan(0);
    // Should be at or near the full sweep
    expect(result).toBeCloseTo((Math.PI * 5) / 6, 5); // 150° = 5π/6
  });

  it('clamps when speed exceeds maxKph', () => {
    const atMax = speedometerNeedleAngle(DEFAULT_CONFIG.maxKph, DEFAULT_CONFIG);
    const overMax = speedometerNeedleAngle(300, DEFAULT_CONFIG);
    expect(overMax).toBe(atMax);
  });

  it('clamps when negative speed exceeds range', () => {
    const atMin = speedometerNeedleAngle(-DEFAULT_CONFIG.maxKph, DEFAULT_CONFIG);
    const overMin = speedometerNeedleAngle(-300, DEFAULT_CONFIG);
    expect(overMin).toBe(atMin);
  });

  it('result is always finite for finite inputs', () => {
    const speeds = [0, 50, 110, 220, -50, -220, 0.001, -0.001];
    for (const speed of speeds) {
      const result = speedometerNeedleAngle(speed, DEFAULT_CONFIG);
      expect(Number.isFinite(result), `result for speed ${speed} should be finite`).toBe(true);
    }
  });

  it('scales linearly (non-negative quadrant)', () => {
    const angle50 = speedometerNeedleAngle(50, DEFAULT_CONFIG);
    const angle100 = speedometerNeedleAngle(100, DEFAULT_CONFIG);
    // 100 kph is exactly 2× 50 kph, so angle should be 2×
    expect(angle100).toBeCloseTo(angle50 * 2, 5);
  });

  it('handles non-zero minKph correctly', () => {
    const config = { minKph: 20, maxKph: 220 };
    const atMin = speedometerNeedleAngle(20, config);
    const atMax = speedometerNeedleAngle(220, config);
    // At min speed the needle should be at the start of sweep (0 offset)
    // Since our function maps linearly: at minKph → angle = 0
    expect(atMin).toBe(0);
    expect(atMax).toBeGreaterThan(0);
  });
});
