import { describe, it, expect } from 'vitest';
import { isUpsideDown, zeroChassisState } from '@/vehicle/ChassisState';

describe('isUpsideDown', () => {
  it('should return false for identity rotation', () => {
    const result = isUpsideDown({ x: 0, y: 0, z: 0, w: 1 }, -0.5);
    expect(result).toBe(false);
  });

  it('should return true for inverted rotation', () => {
    const result = isUpsideDown({ x: 0, y: 0, z: 1, w: 0 }, -0.5);
    expect(result).toBe(true);
  });

  it('should return false for 90 degree tilt', () => {
    const sqrt2_2 = Math.SQRT1_2;
    // 90 y-axis rotation
    const result = isUpsideDown({ x: 0, y: sqrt2_2, z: 0, w: sqrt2_2 }, -0.5);
    expect(result).toBe(false);
  });

  it('should respect threshold', () => {
    expect(isUpsideDown({ x: 0, y: 0, z: 0, w: 1 }, 0.5)).toBe(false);
    expect(isUpsideDown({ x: 0, y: 0, z: 0, w: 1 }, 1.1)).toBe(true);
  });
});

describe('zeroChassisState', () => {
  it('should return zero position and identity rotation', () => {
    const state = zeroChassisState();
    expect(state.position).toEqual({ x: 0, y: 0, z: 0 });
    expect(state.rotation).toEqual({ x: 0, y: 0, z: 0, w: 1 });
    expect(state.grounded).toBe(false);
    expect(state.upsideDown).toBe(false);
  });
});
