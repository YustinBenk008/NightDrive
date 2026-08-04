import { describe, it, expect } from 'vitest';
import {
  computeLocalVectors,
  transformLocalToWorld,
  pointVelocity,
  clamp,
  moveToward,
  dot,
  addVec,
  scaleVec,
} from '@/vehicle/VehicleMath';

describe('computeLocalVectors', () => {
  it('should return identity basis for identity quaternion', () => {
    const b = computeLocalVectors({ x: 0, y: 0, z: 0, w: 1 });
    expect(b.forward).toEqual({ x: 0, y: 0, z: 1 });
    expect(b.right).toEqual({ x: 1, y: 0, z: 0 });
    expect(b.up).toEqual({ x: 0, y: 1, z: 0 });
  });

  it('should rotate forward to +X for 90° yaw', () => {
    const b = computeLocalVectors({ x: 0, y: Math.SQRT1_2, z: 0, w: Math.SQRT1_2 });
    expect(b.forward.x).toBeCloseTo(1, 6);
    expect(b.forward.z).toBeCloseTo(0, 6);
    expect(b.up.y).toBeCloseTo(1, 6);
  });
});

describe('transformLocalToWorld', () => {
  it('should map local +Z forward to world +Z at identity', () => {
    const w = transformLocalToWorld({ x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: 0, w: 1 });
    expect(w).toEqual({ x: 0, y: 0, z: 1 });
  });

  it('should map local +X right to world +X at identity', () => {
    const w = transformLocalToWorld({ x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 0, w: 1 });
    expect(w).toEqual({ x: 1, y: 0, z: 0 });
  });
});

describe('pointVelocity', () => {
  it('should equal linear velocity for zero angular velocity', () => {
    const v = pointVelocity({ x: 2, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 });
    expect(v).toEqual({ x: 2, y: 0, z: 0 });
  });

  it('should include the omega cross radius term', () => {
    const v = pointVelocity({ x: 0, y: 0, z: 0 }, { x: 0, y: 2, z: 0 }, { x: 1, y: 0, z: 0 });
    expect(v.x).toBeCloseTo(0, 6);
    expect(v.z).toBeCloseTo(-2, 6);
  });
});

describe('clamp', () => {
  it('should clamp within bounds', () => {
    expect(clamp(5, 0, 3)).toBe(3);
    expect(clamp(-1, 0, 3)).toBe(0);
    expect(clamp(1.5, 0, 3)).toBe(1.5);
  });
});

describe('moveToward', () => {
  it('should move toward the target by at most the step', () => {
    expect(moveToward(0, 1, 0.5)).toBe(0.5);
    expect(moveToward(0, 1, 2)).toBe(1);
    expect(moveToward(0, 0, 0.5)).toBe(0);
    expect(moveToward(1, 0, 0.25)).toBe(0.75);
  });
});

describe('vector helpers', () => {
  it('should compute dot product', () => {
    expect(dot({ x: 1, y: 2, z: 3 }, { x: 4, y: 5, z: 6 })).toBe(32);
  });

  it('should add and scale vectors', () => {
    expect(addVec({ x: 1, y: 2, z: 3 }, { x: 4, y: 5, z: 6 })).toEqual({
      x: 5,
      y: 7,
      z: 9,
    });
    expect(scaleVec({ x: 1, y: 2, z: 3 }, 2)).toEqual({ x: 2, y: 4, z: 6 });
  });
});
