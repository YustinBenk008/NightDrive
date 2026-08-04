import { describe, it, expect } from 'vitest';
import { defaultPhysicsConfig } from '@/config/physicsConfig';

describe('PhysicsConfig', () => {
  it('should have negative gravity on Y', () => {
    expect(defaultPhysicsConfig.gravity.y).toBeLessThan(0);
  });

  it('should have fixed timestep of 1/60', () => {
    expect(defaultPhysicsConfig.fixedTimestep).toBe(1 / 60);
  });

  it('should cap substeps', () => {
    expect(defaultPhysicsConfig.maxSubSteps).toBeGreaterThan(0);
    expect(defaultPhysicsConfig.maxSubSteps).toBeLessThanOrEqual(20);
  });

  it('should limit accumulated time', () => {
    expect(defaultPhysicsConfig.maxAccumulatedTime).toBeGreaterThan(0);
    expect(defaultPhysicsConfig.maxAccumulatedTime).toBeLessThanOrEqual(1);
  });
});
