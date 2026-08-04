import { beforeAll, describe, expect, it } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import { PhysicsWorld } from '@/physics/PhysicsWorld';
import { defaultPhysicsConfig } from '@/config/physicsConfig';

describe('PhysicsWorld', () => {
  beforeAll(async () => {
    await RAPIER.init();
  });

  it('should apply the configured fixed timestep to Rapier', () => {
    const fixedTimestep = 1 / 120;
    const physics = PhysicsWorld.create(RAPIER, {
      ...defaultPhysicsConfig,
      fixedTimestep,
    });

    expect(physics.getRaw().timestep).toBeCloseTo(fixedTimestep, 8);
    physics.dispose();
  });
});
