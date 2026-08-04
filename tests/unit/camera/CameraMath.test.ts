import { describe, expect, it } from 'vitest';
import {
  clampFinite,
  composeQuaternionData,
  dampScalar,
  dampingAlpha,
  moveTowardExp,
  normalizeQuaternionData,
} from '@/camera/CameraMath';

describe('CameraMath', () => {
  it('returns the exponential damping alpha for a finite frame delta', () => {
    expect(dampingAlpha(8, 1 / 60)).toBeCloseTo(1 - Math.exp(-8 / 60), 12);
  });

  it('clamps finite values and substitutes its fallback for non-finite input', () => {
    expect(clampFinite(-4, 0, 1)).toBe(0);
    expect(clampFinite(4, 0, 1)).toBe(1);
    expect(clampFinite(Number.NaN, 0, 1, 0.5)).toBe(0.5);
  });

  it('always returns finite data when fallback or limits are non-finite', () => {
    expect(clampFinite(Number.NaN, 1, 3, Number.NaN)).toBe(1);
    expect(clampFinite(-2, Number.NaN, 4)).toBe(0);
    expect(clampFinite(3, 2, Number.POSITIVE_INFINITY)).toBe(2);
  });

  it('sanitizes delta time, caps long frames, and never overshoots', () => {
    expect(dampingAlpha(8, 0)).toBe(0);
    expect(dampingAlpha(8, -1)).toBe(0);
    expect(dampingAlpha(8, Number.NaN)).toBe(0);
    expect(dampingAlpha(8, 10)).toBeCloseTo(1 - Math.exp(-0.8), 12);
    expect(dampScalar(0, 10, 8, 1 / 60)).toBeGreaterThan(0);
    expect(dampScalar(0, 10, 8, 1 / 60)).toBeLessThan(10);
  });

  it('converges toward its target without changing the target on invalid values', () => {
    let value = 0;
    for (let frame = 0; frame < 600; frame += 1) value = moveTowardExp(value, 10, 8, 1 / 60);
    expect(value).toBeCloseTo(10, 6);
    expect(moveTowardExp(Number.NaN, 10, 8, 1 / 60)).toBe(10);
  });

  it('produces materially equivalent smoothing at 30 and 60 FPS', () => {
    let at30 = 0;
    let at60 = 0;
    for (let frame = 0; frame < 30; frame += 1) at30 = dampScalar(at30, 1, 8, 1 / 30);
    for (let frame = 0; frame < 60; frame += 1) at60 = dampScalar(at60, 1, 8, 1 / 60);
    expect(at30).toBeCloseTo(at60, 12);
  });

  it('normalizes and composes plain quaternion data without engine dependencies', () => {
    expect(normalizeQuaternionData({ x: 0, y: 0, z: 0, w: 2 })).toEqual({ x: 0, y: 0, z: 0, w: 1 });
    expect(normalizeQuaternionData({ x: Number.NaN, y: 0, z: 0, w: 1 })).toEqual({
      x: 0,
      y: 0,
      z: 0,
      w: 1,
    });
    expect(composeQuaternionData({ x: 0, y: 0, z: 0, w: 1 }, { x: 0, y: 1, z: 0, w: 0 })).toEqual({
      x: 0,
      y: 1,
      z: 0,
      w: 0,
    });
  });
});
