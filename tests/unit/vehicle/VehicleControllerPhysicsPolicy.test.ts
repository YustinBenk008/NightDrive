import { describe, it, expect, beforeAll } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import { VehicleController } from '@/vehicle/VehicleController';
import { defaultVehicleConfig } from '@/config/vehicleConfig';
import { CollisionGroups, interactionGroups } from '@/physics/collision/CollisionGroups';
import type { VehicleInputState } from '@/input/VehicleInputState';

const DT = 1 / 60;

const IDLE: VehicleInputState = {
  throttle: 0,
  brake: 0,
  steering: 0,
  handbrake: false,
  resetRequested: false,
};

let initialized = false;

async function ensureRapier(): Promise<void> {
  if (!initialized) {
    await RAPIER.init();
    initialized = true;
  }
}

function makeWorld(withGround: boolean): RAPIER.World {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  if (withGround) {
    const ground = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.05, 0));
    world.createCollider(RAPIER.ColliderDesc.cuboid(50, 0.05, 50), ground);
  }
  return world;
}

describe('VehicleController physics policy (Lote 3)', () => {
  beforeAll(ensureRapier);

  it('enables CCD on the chassis body (3.1)', () => {
    const world = makeWorld(false);
    const controller = new VehicleController(world, undefined, defaultVehicleConfig, {
      ccdEnabled: true,
    });
    try {
      expect(controller.getBody().isCcdEnabled()).toBe(true);
    } finally {
      controller.dispose();
      world.free();
    }
  });

  it('assigns the chassis collider the VEHICLE member / WORLD filter groups (3.3)', () => {
    const world = makeWorld(false);
    const controller = new VehicleController(world, undefined, defaultVehicleConfig, {
      ccdEnabled: false,
    });
    try {
      const collider = controller.getBody().collider(0);
      const expected = interactionGroups(CollisionGroups.VEHICLE, CollisionGroups.WORLD);
      expect(collider.collisionGroups()).toBe(expected);
    } finally {
      controller.dispose();
      world.free();
    }
  });

  it('allows automatic sleeping only when sleepEnabled is true (3.4)', () => {
    const sleeperWorld = new RAPIER.World({ x: 0, y: 0, z: 0 });
    const keeperWorld = new RAPIER.World({ x: 0, y: 0, z: 0 });
    const sleeper = new VehicleController(sleeperWorld, undefined, defaultVehicleConfig, {
      sleepEnabled: true,
      ccdEnabled: false,
    });
    const keeper = new VehicleController(keeperWorld, undefined, defaultVehicleConfig, {
      sleepEnabled: false,
      ccdEnabled: false,
    });
    try {
      for (let i = 0; i < 180; i++) {
        sleeperWorld.step();
        keeperWorld.step();
      }
      expect(sleeper.getBody().isSleeping()).toBe(true);
      expect(keeper.getBody().isSleeping()).toBe(false);
    } finally {
      sleeper.dispose();
      keeper.dispose();
      sleeperWorld.free();
      keeperWorld.free();
    }
  });

  it('wakes a sleeping chassis on any input (3.4)', () => {
    const world = makeWorld(true);
    const controller = new VehicleController(world, undefined, defaultVehicleConfig, {
      sleepEnabled: true,
      ccdEnabled: false,
    });
    try {
      // Force the body to sleep, as the engine would after a long idle.
      controller.getBody().sleep();
      expect(controller.getBody().isSleeping()).toBe(true);

      // A single throttle press must wake the body so it can move.
      const throttleInput: VehicleInputState = { ...IDLE, throttle: 0.3 };
      controller.step(throttleInput, DT);
      world.step();
      expect(controller.getBody().isSleeping()).toBe(false);
    } finally {
      controller.dispose();
      world.free();
    }
  });
});
