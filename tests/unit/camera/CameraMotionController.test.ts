import { beforeEach, describe, expect, it } from 'vitest';
import { CameraMotionController } from '@/camera/CameraMotionController';
import { defaultCameraAccessibility, defaultCameraConfig } from '@/config/cameraConfig';
import type { CameraAccessibilityConfig } from '@/config/cameraConfig';
import type { VehicleMotionState } from '@/vehicle/VehicleMotionState';

const DEG_TO_RAD = Math.PI / 180;
const DT = 1 / 60;
const FRAMES = 300;

function vehicleMotion(overrides: Partial<VehicleMotionState> = {}): VehicleMotionState {
  return {
    speedMetersPerSecond: 0,
    speedKilometersPerHour: 0,
    forwardSpeed: 0,
    lateralSpeed: 0,
    longitudinalAcceleration: 0,
    steeringAngle: 0,
    averageSuspensionCompression: 0.5,
    groundedWheelCount: 4,
    handbrake: false,
    direction: 'neutral',
    ...overrides,
  };
}

function accessibility(
  overrides: Partial<CameraAccessibilityConfig> = {},
): CameraAccessibilityConfig {
  return { ...defaultCameraAccessibility, ...overrides };
}

describe('CameraMotionController — Step 1: acceleration and braking', () => {
  let controller: CameraMotionController;

  beforeEach(() => {
    controller = new CameraMotionController(defaultCameraConfig);
  });

  it('positive acceleration pitches backward (up) and pushes the view slightly backward', () => {
    for (let frame = 0; frame < FRAMES; frame += 1) {
      controller.update(vehicleMotion({ longitudinalAcceleration: 1 }), accessibility(), DT);
    }
    const state = controller.state;
    expect(state.accelerationPitch).toBeCloseTo(1 * defaultCameraConfig.motion.pitchStrength, 10);
    expect(state.accelerationPitch).toBeGreaterThan(0);
    expect(state.brakingPitch).toBe(0);
    expect(state.longitudinalOffset).toBeLessThan(0);
    expect(state.longitudinalOffset).toBeCloseTo(-0.002, 8);
    expect(state.pitchOffset).toBeCloseTo(state.accelerationPitch, 12);
  });

  it('limits acceleration pitch to the configured maximum pitch', () => {
    for (let frame = 0; frame < FRAMES; frame += 1) {
      controller.update(vehicleMotion({ longitudinalAcceleration: 100 }), accessibility(), DT);
    }
    expect(controller.state.accelerationPitch).toBeCloseTo(
      defaultCameraConfig.motion.maxPitchDeg * DEG_TO_RAD,
      10,
    );
    expect(controller.state.longitudinalOffset).toBeCloseTo(-0.02, 8);
  });

  it('negative acceleration (braking) pitches forward and pushes the view slightly forward', () => {
    for (let frame = 0; frame < FRAMES; frame += 1) {
      controller.update(vehicleMotion({ longitudinalAcceleration: -1 }), accessibility(), DT);
    }
    const state = controller.state;
    expect(state.brakingPitch).toBeCloseTo(-1 * defaultCameraConfig.motion.pitchStrength, 10);
    expect(state.brakingPitch).toBeLessThan(0);
    expect(state.accelerationPitch).toBe(0);
    expect(state.longitudinalOffset).toBeGreaterThan(0);
    expect(state.longitudinalOffset).toBeCloseTo(0.002, 8);
    expect(state.pitchOffset).toBeCloseTo(state.brakingPitch, 12);
  });

  it('limits braking pitch to the configured maximum pitch', () => {
    for (let frame = 0; frame < FRAMES; frame += 1) {
      controller.update(vehicleMotion({ longitudinalAcceleration: -100 }), accessibility(), DT);
    }
    expect(controller.state.brakingPitch).toBeCloseTo(
      -defaultCameraConfig.motion.maxPitchDeg * DEG_TO_RAD,
      10,
    );
  });

  it('produces zero pitch and zero longitudinal offset when acceleration is zero', () => {
    const state = controller.update(vehicleMotion(), accessibility(), DT);
    expect(state.accelerationPitch).toBe(0);
    expect(state.brakingPitch).toBe(0);
    expect(state.longitudinalOffset).toBe(0);
    expect(state.pitchOffset).toBe(0);
  });

  it('never snaps the secondary motion instantly to its target', () => {
    controller.update(vehicleMotion({ longitudinalAcceleration: 1 }), accessibility(), DT);
    const state = controller.state;
    expect(state.accelerationPitch).toBeGreaterThan(0);
    expect(state.accelerationPitch).toBeLessThan(defaultCameraConfig.motion.pitchStrength);
  });

  it('zero motion intensity forces all secondary motion channels to zero', () => {
    for (let frame = 0; frame < FRAMES; frame += 1) {
      controller.update(
        vehicleMotion({
          longitudinalAcceleration: 5,
          lateralSpeed: 2,
          averageSuspensionCompression: 0.8,
        }),
        accessibility({ motionIntensity: 0 }),
        DT,
      );
    }
    const state = controller.state;
    expect(state.accelerationPitch).toBe(0);
    expect(state.brakingPitch).toBe(0);
    expect(state.roll).toBe(0);
    expect(state.verticalOffset).toBe(0);
    expect(state.longitudinalOffset).toBe(0);
    expect(state.pitchOffset).toBe(0);
    expect(state.rollOffset).toBe(0);
    expect(state.fov).toBe(defaultCameraConfig.fov);
    expect(state.magnitude).toBe(0);
  });
});

describe('CameraMotionController — Step 2: corner roll and reduced motion', () => {
  let controller: CameraMotionController;

  beforeEach(() => {
    controller = new CameraMotionController(defaultCameraConfig);
  });

  it('opposite lateral velocities produce opposite curve roll', () => {
    for (let frame = 0; frame < FRAMES; frame += 1) {
      controller.update(vehicleMotion({ lateralSpeed: 1 }), accessibility(), DT);
    }
    const right = controller.state.roll;
    expect(right).toBeCloseTo(1 * defaultCameraConfig.motion.rollStrength, 10);

    const leftController = new CameraMotionController(defaultCameraConfig);
    for (let frame = 0; frame < FRAMES; frame += 1) {
      leftController.update(vehicleMotion({ lateralSpeed: -1 }), accessibility(), DT);
    }
    expect(leftController.state.roll).toBeCloseTo(-right, 10);
  });

  it('limits curve roll to the configured maximum roll', () => {
    for (let frame = 0; frame < FRAMES; frame += 1) {
      controller.update(vehicleMotion({ lateralSpeed: 100 }), accessibility(), DT);
    }
    expect(controller.state.roll).toBeCloseTo(
      defaultCameraConfig.motion.maxRollDeg * DEG_TO_RAD,
      10,
    );
    expect(controller.state.rollOffset).toBeCloseTo(controller.state.roll, 12);
  });

  it('keeps all outputs inside the configured clamps under extreme inputs', () => {
    for (let frame = 0; frame < FRAMES; frame += 1) {
      controller.update(
        vehicleMotion({
          longitudinalAcceleration: 1000,
          lateralSpeed: 1000,
          averageSuspensionCompression: 1,
          speedMetersPerSecond: 500,
        }),
        accessibility(),
        DT,
      );
    }
    const state = controller.state;
    const maxPitch = defaultCameraConfig.motion.maxPitchDeg * DEG_TO_RAD;
    const maxRoll = defaultCameraConfig.motion.maxRollDeg * DEG_TO_RAD;
    expect(state.accelerationPitch).toBeLessThanOrEqual(maxPitch + 1e-9);
    expect(state.accelerationPitch).toBeGreaterThanOrEqual(0);
    expect(state.pitchOffset).toBeLessThanOrEqual(maxPitch + 1e-9);
    expect(state.pitchOffset).toBeGreaterThanOrEqual(-maxPitch - 1e-9);
    expect(state.roll).toBeLessThanOrEqual(maxRoll + 1e-9);
    expect(state.roll).toBeGreaterThanOrEqual(-maxRoll - 1e-9);
    expect(state.verticalOffset).toBeLessThanOrEqual(0.1);
    expect(state.verticalOffset).toBeGreaterThanOrEqual(-0.1);
    expect(state.longitudinalOffset).toBeLessThanOrEqual(0.02);
    expect(state.longitudinalOffset).toBeGreaterThanOrEqual(-0.02);
  });

  it('reduced motion scales pitch, roll, and offsets and disables dynamic FOV', () => {
    for (let frame = 0; frame < FRAMES; frame += 1) {
      controller.update(
        vehicleMotion({ longitudinalAcceleration: 100, lateralSpeed: 100 }),
        accessibility({ reducedMotion: true }),
        DT,
      );
    }
    const state = controller.state;
    expect(state.accelerationPitch).toBeCloseTo(
      0.5 * defaultCameraConfig.motion.maxPitchDeg * DEG_TO_RAD,
      10,
    );
    expect(state.roll).toBeCloseTo(0.5 * defaultCameraConfig.motion.maxRollDeg * DEG_TO_RAD, 10);
    expect(state.longitudinalOffset).toBeCloseTo(-0.01, 8);
    expect(state.fov).toBe(defaultCameraConfig.fov);
  });

  it('motion intensity scales every channel proportionally', () => {
    for (let frame = 0; frame < FRAMES; frame += 1) {
      controller.update(
        vehicleMotion({ longitudinalAcceleration: 100, lateralSpeed: 100 }),
        accessibility({ motionIntensity: 0.5 }),
        DT,
      );
    }
    const state = controller.state;
    expect(state.accelerationPitch).toBeCloseTo(
      0.5 * defaultCameraConfig.motion.maxPitchDeg * DEG_TO_RAD,
      10,
    );
    expect(state.roll).toBeCloseTo(0.5 * defaultCameraConfig.motion.maxRollDeg * DEG_TO_RAD, 10);
  });

  it('vertical offset follows suspension compression against a rest baseline', () => {
    for (let frame = 0; frame < FRAMES; frame += 1) {
      controller.update(vehicleMotion({ averageSuspensionCompression: 0.2 }), accessibility(), DT);
    }
    expect(controller.state.verticalOffset).toBeCloseTo(0.015, 8);
    expect(controller.state.verticalOffset).toBeGreaterThan(0);

    const compressed = new CameraMotionController(defaultCameraConfig);
    for (let frame = 0; frame < FRAMES; frame += 1) {
      compressed.update(vehicleMotion({ averageSuspensionCompression: 0.8 }), accessibility(), DT);
    }
    expect(compressed.state.verticalOffset).toBeCloseTo(-0.015, 8);
    expect(compressed.state.verticalOffset).toBeLessThan(0);
  });

  it('dynamic FOV increases with speed and clamps to about two degrees', () => {
    for (let frame = 0; frame < FRAMES; frame += 1) {
      controller.update(vehicleMotion({ speedMetersPerSecond: 20 }), accessibility(), DT);
    }
    expect(controller.state.fov).toBeCloseTo(defaultCameraConfig.fov + 2 * DEG_TO_RAD, 8);

    const fast = new CameraMotionController(defaultCameraConfig);
    for (let frame = 0; frame < FRAMES; frame += 1) {
      fast.update(vehicleMotion({ speedMetersPerSecond: 200 }), accessibility(), DT);
    }
    expect(fast.state.fov).toBeCloseTo(defaultCameraConfig.fov + 2 * DEG_TO_RAD, 8);
  });

  it('motion intensity scales the dynamic FOV offset', () => {
    for (let frame = 0; frame < FRAMES; frame += 1) {
      controller.update(
        vehicleMotion({ speedMetersPerSecond: 20 }),
        accessibility({ motionIntensity: 0.5 }),
        DT,
      );
    }
    expect(controller.state.fov).toBeCloseTo(defaultCameraConfig.fov + 0.5 * 2 * DEG_TO_RAD, 8);
  });

  it('disables dynamic FOV when reduced motion is enabled', () => {
    for (let frame = 0; frame < FRAMES; frame += 1) {
      controller.update(
        vehicleMotion({ speedMetersPerSecond: 40 }),
        accessibility({ reducedMotion: true }),
        DT,
      );
    }
    expect(controller.state.fov).toBe(defaultCameraConfig.fov);
  });

  it('disables dynamic FOV when dynamicFovEnabled is false', () => {
    for (let frame = 0; frame < FRAMES; frame += 1) {
      controller.update(
        vehicleMotion({ speedMetersPerSecond: 40 }),
        accessibility({ dynamicFovEnabled: false }),
        DT,
      );
    }
    expect(controller.state.fov).toBe(defaultCameraConfig.fov);
  });

  it('reports a normalized magnitude for telemetry', () => {
    for (let frame = 0; frame < FRAMES; frame += 1) {
      controller.update(vehicleMotion({ longitudinalAcceleration: 1 }), accessibility(), DT);
    }
    const maxPitch = defaultCameraConfig.motion.maxPitchDeg * DEG_TO_RAD;
    const expected = defaultCameraConfig.motion.pitchStrength / maxPitch;
    expect(controller.state.magnitude).toBeCloseTo(expected, 4);
    expect(controller.state.magnitude).toBeGreaterThan(0);
    expect(controller.state.magnitude).toBeLessThanOrEqual(1);
  });

  it('resets all channels back to rest values', () => {
    for (let frame = 0; frame < FRAMES; frame += 1) {
      controller.update(
        vehicleMotion({ longitudinalAcceleration: 5, lateralSpeed: 3 }),
        accessibility(),
        DT,
      );
    }
    controller.reset();
    const state = controller.state;
    expect(state.accelerationPitch).toBe(0);
    expect(state.brakingPitch).toBe(0);
    expect(state.roll).toBe(0);
    expect(state.verticalOffset).toBe(0);
    expect(state.longitudinalOffset).toBe(0);
    expect(state.pitchOffset).toBe(0);
    expect(state.rollOffset).toBe(0);
    expect(state.fov).toBe(defaultCameraConfig.fov);
    expect(state.magnitude).toBe(0);
  });
});
