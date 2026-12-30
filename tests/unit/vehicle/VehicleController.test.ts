import { describe, it, expect, beforeAll } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { VehicleController } from '@/vehicle/VehicleController';
import { defaultVehicleConfig } from '@/config/vehicleConfig';
import type { VehicleConfig } from '@/config/vehicleConfig';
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

function makeController(
  world: RAPIER.World,
  overrides: Partial<VehicleConfig> = {},
): VehicleController {
  const config: VehicleConfig = {
    ...defaultVehicleConfig,
    ...overrides,
    body: { ...defaultVehicleConfig.body, ...overrides.body },
  };
  return new VehicleController(world, undefined, config);
}

/** Advances `ticks` fixed steps, applying `input` before every world step. */
function drive(
  controller: VehicleController,
  world: RAPIER.World,
  input: VehicleInputState,
  ticks: number,
): void {
  for (let i = 0; i < ticks; i++) {
    controller.step(input, DT);
    world.step();
    controller.captureAfterStep();
  }
}

describe('VehicleController (physics scenarios)', () => {
  beforeAll(ensureRapier);

  it('should expose a stationary motion state before the first fixed step', () => {
    const controller = makeController(makeWorld(false));

    expect(controller.getMotionState()).toMatchObject({
      speedMetersPerSecond: 0,
      speedKilometersPerHour: 0,
      forwardSpeed: 0,
      lateralSpeed: 0,
      longitudinalAcceleration: 0,
      steeringAngle: 0,
      averageSuspensionCompression: 0,
      groundedWheelCount: 0,
      handbrake: false,
      direction: 'neutral',
    });
  });

  it('should convert chassis speed from meters per second to kilometers per hour', () => {
    const controller = makeController(makeWorld(false));
    controller.getBody().setLinvel({ x: 0, y: 0, z: 10 }, true);

    controller.step(IDLE, DT);

    expect(controller.getMotionState().speedMetersPerSecond).toBeCloseTo(10, 6);
    expect(controller.getMotionState().speedKilometersPerHour).toBeCloseTo(36, 6);
  });

  it('should expose processed steering and Ackermann front wheel angles from the fixed step', () => {
    const controller = makeController(makeWorld(false));

    controller.step({ ...IDLE, steering: 0.5, handbrake: true }, DT);

    const motion = controller.getMotionState();
    const wheels = controller.getWheelStates();
    const frontLeft = wheels[0]!;
    const frontRight = wheels[1]!;
    expect(frontLeft.steerAngle).toBeGreaterThan(0);
    expect(frontRight.steerAngle).toBeGreaterThan(motion.steeringAngle);
    expect(frontLeft.steerAngle).toBeLessThan(motion.steeringAngle);
    expect(motion.handbrake).toBe(true);
  });

  it('should report finite fixed-step acceleration and local lateral speed', () => {
    const controller = makeController(makeWorld(false));
    controller.getBody().setLinvel({ x: 3, y: 0, z: 10 }, true);
    controller.step(IDLE, DT);
    controller.getBody().setLinvel({ x: 3, y: 0, z: 12 }, true);
    controller.step(IDLE, DT);

    const motion = controller.getMotionState();
    expect(motion.forwardSpeed).toBeCloseTo(12, 6);
    expect(motion.lateralSpeed).toBeCloseTo(3, 6);
    expect(Number.isFinite(motion.longitudinalAcceleration)).toBe(true);
    expect(motion.longitudinalAcceleration).toBeCloseTo(120, 6);
  });

  it('should report grounded wheels and average suspension compression', () => {
    const world = makeWorld(true);
    const controller = makeController(world);
    drive(controller, world, IDLE, 180);

    const wheels = controller.getWheelStates();
    const motion = controller.getMotionState();
    const expectedCompression =
      wheels.reduce((sum, wheel) => sum + wheel.compression, 0) / wheels.length;
    expect(motion.groundedWheelCount).toBe(wheels.filter((wheel) => wheel.contact).length);
    expect(motion.groundedWheelCount).toBe(4);
    expect(motion.averageSuspensionCompression).toBeCloseTo(expectedCompression, 6);
  });

  it('should classify forward, reverse, and near-stationary speeds', () => {
    const controller = makeController(makeWorld(false));

    controller.getBody().setLinvel({ x: 0, y: 0, z: 0.05 }, true);
    controller.step(IDLE, DT);
    expect(controller.getMotionState().direction).toBe('neutral');

    controller.getBody().setLinvel({ x: 0, y: 0, z: 0.11 }, true);
    controller.step(IDLE, DT);
    expect(controller.getMotionState().direction).toBe('forward');

    controller.getBody().setLinvel({ x: 0, y: 0, z: -0.11 }, true);
    controller.step(IDLE, DT);
    expect(controller.getMotionState().direction).toBe('reverse');
  });

  it('should interpolate the visual root while its chassis child remains locally aligned', () => {
    const world = makeWorld(false);
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const controller = new VehicleController(world, scene);

    try {
      const root = controller.getVisualRoot();
      const mesh = controller.getMesh();
      expect(root).not.toBeNull();
      expect(root!.name).toBe('vehicleVisualRoot');
      expect(mesh?.parent).toBe(root);
      expect(mesh?.position.asArray()).toEqual([0, 0, 0]);
      expect(mesh?.rotationQuaternion?.asArray()).toEqual([0, 0, 0, 1]);

      controller.captureAfterStep();
      controller.getBody().setTranslation({ x: 2, y: 3, z: -1 }, true);
      controller.getBody().setRotation({ x: 0, y: Math.SQRT1_2, z: 0, w: Math.SQRT1_2 }, true);
      controller.captureAfterStep();
      controller.applyInterpolation(0.5);

      const visual = controller.getVisualTransform();
      expect(visual.position.x).toBeCloseTo(1, 6);
      expect(visual.position.y).toBeCloseTo(2.25, 6);
      expect(visual.position.z).toBeCloseTo(-3, 6);
      expect(visual.rotation.y).toBeCloseTo(Math.sin(Math.PI / 8), 6);
      expect(visual.rotation.w).toBeCloseTo(Math.cos(Math.PI / 8), 6);
    } finally {
      controller.dispose();
      scene.dispose();
      engine.dispose();
    }
  });

  it('should apply the configured local center of mass', () => {
    const world = makeWorld(false);
    const controller = makeController(world);

    const localCom = controller.getBody().localCom();
    expect(localCom.x).toBeCloseTo(defaultVehicleConfig.body.centerOfMassOffset.x, 6);
    expect(localCom.y).toBeCloseTo(defaultVehicleConfig.body.centerOfMassOffset.y, 6);
    expect(localCom.z).toBeCloseTo(defaultVehicleConfig.body.centerOfMassOffset.z, 6);
  });

  it('should rest on the ground with all wheels in contact', () => {
    const world = makeWorld(true);
    const controller = makeController(world);
    drive(controller, world, IDLE, 180);

    const st = controller.getState();
    expect(st.grounded).toBe(true);
    expect(st.upsideDown).toBe(false);
    expect(st.position.y).toBeGreaterThan(0.4);
    expect(st.position.y).toBeLessThan(1.2);
    for (const w of controller.getWheelStates()) {
      expect(w.contact).toBe(true);
      expect(w.load).toBeGreaterThan(0);
    }
  });

  it('should accelerate forward with throttle', () => {
    const world = makeWorld(true);
    const controller = makeController(world);
    drive(controller, world, { ...IDLE, throttle: 1 }, 120);

    const st = controller.getState();
    expect(st.linearVelocity.z).toBeGreaterThan(3);
    expect(st.position.z).toBeGreaterThan(-2);
  });

  it('should brake to a halt when brake is applied', () => {
    const world = makeWorld(true);
    const controller = makeController(world);
    drive(controller, world, { ...IDLE, throttle: 1 }, 90);
    const fast = controller.getState().linearVelocity.z;
    expect(fast).toBeGreaterThan(3);

    // Brake until the car stops, then release (holding brake reverses).
    drive(controller, world, { ...IDLE, brake: 1 }, 45);
    drive(controller, world, IDLE, 30);
    const stopped = controller.getState().linearVelocity.z;
    expect(Math.abs(stopped)).toBeLessThan(Math.abs(fast));
    expect(Math.abs(stopped)).toBeLessThan(1.5);
  });

  it('should reverse when brake is held from rest', () => {
    const world = makeWorld(true);
    const controller = makeController(world);
    drive(controller, world, { ...IDLE, brake: 1 }, 120);

    const st = controller.getState();
    expect(st.linearVelocity.z).toBeLessThan(-0.5);
  });

  it('should change heading while steering', () => {
    const world = makeWorld(true);
    const controller = makeController(world);
    drive(controller, world, { ...IDLE, throttle: 1, steering: 1 }, 120);

    const st = controller.getState();
    expect(Math.abs(st.position.x)).toBeGreaterThan(0.5);
    expect(st.rotation.w).toBeLessThan(0.999);
  });

  it('should slow down when the handbrake is held', () => {
    const world = makeWorld(true);
    const controller = makeController(world);
    drive(controller, world, { ...IDLE, throttle: 1 }, 90);
    const fast = controller.getState().linearVelocity.z;

    drive(controller, world, { ...IDLE, handbrake: true }, 90);
    const slowed = controller.getState().linearVelocity.z;
    expect(Math.abs(slowed)).toBeLessThan(Math.abs(fast));
  });

  it('should lose contact while airborne', () => {
    const world = makeWorld(false);
    const controller = makeController(world);
    drive(controller, world, IDLE, 30);

    for (const w of controller.getWheelStates()) {
      expect(w.contact).toBe(false);
    }
  });

  it('should report upside-down and reset back to spawn', () => {
    const world = makeWorld(true);
    const flipped = makeController(world, {
      body: {
        ...defaultVehicleConfig.body,
        spawnPosition: { x: 0, y: 2, z: -5 },
        spawnRotation: { x: 1, y: 0, z: 0, w: 0 }, // 180° about X
      },
    });
    drive(flipped, world, IDLE, 120);
    expect(flipped.getState().upsideDown).toBe(true);

    flipped.reset();
    const st = flipped.getState();
    expect(Math.abs(st.position.x)).toBeLessThan(0.1);
    expect(Math.abs(st.position.z + 5)).toBeLessThan(0.1);
  });

  it('should expose per-wheel telemetry while driving', () => {
    const world = makeWorld(true);
    const controller = makeController(world);
    drive(controller, world, { ...IDLE, throttle: 1, steering: 0.5 }, 90);

    const wheels = controller.getWheelStates();
    expect(wheels).toHaveLength(4);
    for (const w of wheels) {
      expect(w.steerAngle).toBeDefined();
      expect(w.forwardSpeed).toBeDefined();
      expect(w.longitudinalSlip).toBeGreaterThanOrEqual(-1);
      expect(w.longitudinalSlip).toBeLessThanOrEqual(1);
      expect(w.longitudinalForce).toBeDefined();
      expect(w.lateralForce).toBeDefined();
    }
  });

  it('should bias brake force toward the front axle', () => {
    const world = makeWorld(true);
    const controller = makeController(world);
    drive(controller, world, { ...IDLE, throttle: 1 }, 120);

    let frontSum = 0;
    let rearSum = 0;
    for (let i = 0; i < 10; i++) {
      controller.step({ ...IDLE, brake: 1 }, DT);
      world.step();
      controller.captureAfterStep();
      controller.getWheelStates().forEach((w, idx) => {
        const f = Math.max(-w.longitudinalForce, 0);
        if (idx < 2) frontSum += f;
        else rearSum += f;
      });
    }
    expect(frontSum).toBeGreaterThan(rearSum * 1.5);
  });

  it('should not reverse immediately when brake is held from rest', () => {
    const world = makeWorld(true);
    const controller = makeController(world);
    drive(controller, world, IDLE, 60);

    // 10 ticks (≈0.17s) is below reverseEngageDelay (0.4s): no reverse yet.
    drive(controller, world, { ...IDLE, brake: 1 }, 10);
    expect(controller.getState().linearVelocity.z).toBeGreaterThan(-0.1);

    // Holding brake long enough engages reverse.
    drive(controller, world, { ...IDLE, brake: 1 }, 50);
    expect(controller.getState().linearVelocity.z).toBeLessThan(-0.2);
  });

  it('should keep the rear planted and stop under hard braking', () => {
    const world = makeWorld(true);
    const controller = makeController(world);
    drive(controller, world, { ...IDLE, throttle: 1 }, 120);
    expect(controller.getState().linearVelocity.z).toBeGreaterThan(3);

    let allPlanted = true;
    for (let i = 0; i < 70; i++) {
      controller.step({ ...IDLE, brake: 1 }, DT);
      world.step();
      controller.captureAfterStep();
      for (const w of controller.getWheelStates()) {
        if (!w.contact) allPlanted = false;
      }
    }

    const vz = controller.getState().linearVelocity.z;
    expect(allPlanted).toBe(true);
    // Stopped but still rolling forward (brake held less than the
    // reverseEngageDelay at rest, so it must not have flipped to reverse).
    expect(vz).toBeGreaterThan(0);
    expect(vz).toBeLessThan(1.5);
  });

  it('should stay level without bouncing during a sustained turn', () => {
    const world = makeWorld(true);
    const controller = makeController(world);
    drive(controller, world, IDLE, 60);

    let maxVy = 0;
    let minY = Infinity;
    for (let i = 0; i < 150; i++) {
      controller.step({ ...IDLE, throttle: 0.6, steering: 1 }, DT);
      world.step();
      controller.captureAfterStep();
      const st = controller.getState();
      maxVy = Math.max(maxVy, Math.abs(st.linearVelocity.y));
      minY = Math.min(minY, st.position.y);
    }
    expect(maxVy).toBeLessThan(2.5);
    expect(minY).toBeGreaterThan(0.2);
    expect(controller.getState().rotation.w).toBeLessThan(0.999);
  });

  it('should remain stable during a fast corner', () => {
    const world = makeWorld(true);
    const controller = makeController(world);
    drive(controller, world, IDLE, 60);
    drive(controller, world, { ...IDLE, throttle: 1 }, 120);
    drive(controller, world, { ...IDLE, throttle: 0.4, steering: 1 }, 90);

    const st = controller.getState();
    expect(st.upsideDown).toBe(false);
    expect(st.position.y).toBeGreaterThan(0.4);
  });

  it('should reduce rear lateral grip while the handbrake is held', () => {
    const run = (handbrake: boolean): number => {
      const world = makeWorld(true);
      const controller = makeController(world);
      drive(controller, world, IDLE, 60);
      drive(controller, world, { ...IDLE, throttle: 1 }, 60);

      const input = { ...IDLE, throttle: 0.4, steering: 1, handbrake };
      let rearLat = 0;
      let count = 0;
      for (let i = 0; i < 60; i++) {
        controller.step(input, DT);
        world.step();
        controller.captureAfterStep();
        controller.getWheelStates().forEach((w, idx) => {
          if (idx >= 2) {
            rearLat += Math.abs(w.lateralForce);
            count++;
          }
        });
      }
      return rearLat / Math.max(count, 1);
    };

    const without = run(false);
    const withHandbrake = run(true);
    expect(withHandbrake).toBeLessThan(without);
  });

  it('should compute identical wheel motion after translating the vehicle in world space', () => {
    const sampleAt = (x: number): readonly { forwardSpeed: number; lateralSpeed: number }[] => {
      const world = makeWorld(true);
      const controller = makeController(world);
      const body = controller.getBody();
      body.setTranslation({ x, y: 0.82, z: 0 }, true);
      body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
      body.setLinvel({ x: 0, y: 0, z: 10 }, true);
      body.setAngvel({ x: 0, y: 1, z: 0 }, true);

      controller.step(IDLE, DT);
      return controller.getWheelStates().map((wheel) => ({
        forwardSpeed: wheel.forwardSpeed,
        lateralSpeed: wheel.lateralSpeed,
      }));
    };

    const atOrigin = sampleAt(0);
    const translated = sampleAt(20);

    expect(translated).toHaveLength(atOrigin.length);
    translated.forEach((wheel, index) => {
      expect(wheel.forwardSpeed).toBeCloseTo(atOrigin[index]!.forwardSpeed, 6);
      expect(wheel.lateralSpeed).toBeCloseTo(atOrigin[index]!.lateralSpeed, 6);
    });
  });
});
