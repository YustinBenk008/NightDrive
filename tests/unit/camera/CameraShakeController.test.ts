import { beforeEach, describe, expect, it } from 'vitest';
import { CameraShakeController } from '@/camera/CameraShakeController';
import { defaultCameraAccessibility, defaultCameraConfig } from '@/config/cameraConfig';
import type { CameraAccessibilityConfig } from '@/config/cameraConfig';
import type { VehicleMotionState } from '@/vehicle/VehicleMotionState';

const DEG_TO_RAD = Math.PI / 180;
const DT = 1 / 60;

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

describe('CameraShakeController — Step 3: deterministic vibration', () => {
  let controller: CameraShakeController;

  beforeEach(() => {
    controller = new CameraShakeController(defaultCameraConfig);
  });

  it('produces identical shake for equal time and state across instances', () => {
    const other = new CameraShakeController(defaultCameraConfig);
    const motion = vehicleMotion({ speedMetersPerSecond: 20 });
    const a = controller.update(motion, accessibility(), 1.2345, DT);
    const b = other.update(motion, accessibility(), 1.2345, DT);
    expect(a.position.x).toBeCloseTo(b.position.x, 12);
    expect(a.position.y).toBeCloseTo(b.position.y, 12);
    expect(a.position.z).toBeCloseTo(b.position.z, 12);
    expect(a.rotation.x).toBeCloseTo(b.rotation.x, 12);
    expect(a.rotation.y).toBeCloseTo(b.rotation.y, 12);
    expect(a.rotation.z).toBeCloseTo(b.rotation.z, 12);
    expect(a.magnitude).toBeCloseTo(b.magnitude, 12);
  });

  it('is reproducible for the same elapsed time at steady state', () => {
    const motion = vehicleMotion({ speedMetersPerSecond: 20 });
    for (let frame = 0; frame < 120; frame += 1) {
      controller.update(motion, accessibility(), frame * DT, DT);
    }
    const t = 3.5;
    const first = controller.update(motion, accessibility(), t, DT);
    const snapshot = {
      x: first.position.x,
      y: first.position.y,
      z: first.position.z,
      rx: first.rotation.x,
      ry: first.rotation.y,
      rz: first.rotation.z,
      magnitude: first.magnitude,
    };
    const second = controller.update(motion, accessibility(), t, DT);
    expect(second.position.x).toBeCloseTo(snapshot.x, 12);
    expect(second.position.y).toBeCloseTo(snapshot.y, 12);
    expect(second.position.z).toBeCloseTo(snapshot.z, 12);
    expect(second.rotation.x).toBeCloseTo(snapshot.rx, 12);
    expect(second.rotation.y).toBeCloseTo(snapshot.ry, 12);
    expect(second.rotation.z).toBeCloseTo(snapshot.rz, 12);
    expect(second.magnitude).toBeCloseTo(snapshot.magnitude, 12);
  });

  it('produces zero shake with no grounded wheels', () => {
    const state = controller.update(
      vehicleMotion({ speedMetersPerSecond: 30, groundedWheelCount: 0 }),
      accessibility(),
      1,
      DT,
    );
    expect(state.position.x).toBe(0);
    expect(state.position.y).toBe(0);
    expect(state.position.z).toBe(0);
    expect(state.rotation.x).toBe(0);
    expect(state.rotation.y).toBe(0);
    expect(state.rotation.z).toBe(0);
    expect(state.magnitude).toBe(0);
  });

  it('produces zero shake when vibration is disabled', () => {
    const state = controller.update(
      vehicleMotion({ speedMetersPerSecond: 30 }),
      accessibility({ vibrationEnabled: false }),
      1,
      DT,
    );
    expect(state.position.x).toBe(0);
    expect(state.rotation.x).toBe(0);
    expect(state.magnitude).toBe(0);
  });

  it('produces zero shake when motion intensity is zero', () => {
    const state = controller.update(
      vehicleMotion({ speedMetersPerSecond: 30 }),
      accessibility({ motionIntensity: 0 }),
      1,
      DT,
    );
    expect(state.position.x).toBe(0);
    expect(state.rotation.x).toBe(0);
    expect(state.magnitude).toBe(0);
  });

  it('produces zero shake when the vehicle is stationary', () => {
    for (let frame = 0; frame < 60; frame += 1) {
      controller.update(
        vehicleMotion({ speedMetersPerSecond: 0 }),
        accessibility(),
        frame * DT,
        DT,
      );
    }
    expect(controller.state.magnitude).toBe(0);
    expect(controller.state.position.x).toBe(0);
    expect(controller.state.rotation.x).toBe(0);
  });

  it('clamps position and rotation amplitudes at high speed and compression', () => {
    const motion = vehicleMotion({ speedMetersPerSecond: 1000, averageSuspensionCompression: 1 });
    for (let frame = 0; frame < 120; frame += 1) {
      controller.update(motion, accessibility(), frame * DT, DT);
    }
    const state = controller.state;
    const posAmp = defaultCameraConfig.vibration.positionAmplitude;
    const rotAmp = defaultCameraConfig.vibration.rotationAmplitudeDeg * DEG_TO_RAD;
    expect(state.magnitude).toBeLessThanOrEqual(1);
    expect(Math.abs(state.position.x)).toBeLessThanOrEqual(posAmp + 1e-12);
    expect(Math.abs(state.position.y)).toBeLessThanOrEqual(posAmp + 1e-12);
    expect(Math.abs(state.position.z)).toBeLessThanOrEqual(posAmp + 1e-12);
    expect(Math.abs(state.rotation.x)).toBeLessThanOrEqual(rotAmp + 1e-12);
    expect(Math.abs(state.rotation.y)).toBeLessThanOrEqual(rotAmp + 1e-12);
    expect(Math.abs(state.rotation.z)).toBeLessThanOrEqual(rotAmp + 1e-12);
  });

  it('varies continuously between sequential times', () => {
    const motion = vehicleMotion({ speedMetersPerSecond: 40, averageSuspensionCompression: 1 });
    for (let frame = 0; frame < 60; frame += 1) {
      controller.update(motion, accessibility(), frame * DT, DT);
    }
    const t = 7.25;
    const before = controller.update(motion, accessibility(), t, DT);
    const after = controller.update(motion, accessibility(), t + 0.001, DT);
    const posAmp = defaultCameraConfig.vibration.positionAmplitude;
    const rotAmp = defaultCameraConfig.vibration.rotationAmplitudeDeg * DEG_TO_RAD;
    expect(Math.abs(after.position.x - before.position.x)).toBeLessThan(0.15 * posAmp);
    expect(Math.abs(after.position.y - before.position.y)).toBeLessThan(0.15 * posAmp);
    expect(Math.abs(after.position.z - before.position.z)).toBeLessThan(0.15 * posAmp);
    expect(Math.abs(after.rotation.x - before.rotation.x)).toBeLessThan(0.15 * rotAmp);
    expect(Math.abs(after.rotation.y - before.rotation.y)).toBeLessThan(0.15 * rotAmp);
    expect(Math.abs(after.rotation.z - before.rotation.z)).toBeLessThan(0.15 * rotAmp);
  });

  it('scales magnitude with speed and suspension compression', () => {
    const idling = new CameraShakeController(defaultCameraConfig);
    for (let frame = 0; frame < 120; frame += 1) {
      idling.update(
        vehicleMotion({ speedMetersPerSecond: 10, averageSuspensionCompression: 0.5 }),
        accessibility(),
        frame * DT,
        DT,
      );
    }
    const bumpy = new CameraShakeController(defaultCameraConfig);
    for (let frame = 0; frame < 120; frame += 1) {
      bumpy.update(
        vehicleMotion({ speedMetersPerSecond: 40, averageSuspensionCompression: 1 }),
        accessibility(),
        frame * DT,
        DT,
      );
    }
    expect(bumpy.state.magnitude).toBeGreaterThan(idling.state.magnitude);
    expect(bumpy.state.magnitude).toBeGreaterThan(0);
  });

  it('resets magnitude and outputs back to zero', () => {
    const motion = vehicleMotion({ speedMetersPerSecond: 40, averageSuspensionCompression: 1 });
    for (let frame = 0; frame < 60; frame += 1) {
      controller.update(motion, accessibility(), frame * DT, DT);
    }
    expect(controller.state.magnitude).toBeGreaterThan(0);
    controller.reset();
    expect(controller.state.magnitude).toBe(0);
    expect(controller.state.position.x).toBe(0);
    expect(controller.state.position.y).toBe(0);
    expect(controller.state.position.z).toBe(0);
    expect(controller.state.rotation.x).toBe(0);
    expect(controller.state.rotation.y).toBe(0);
    expect(controller.state.rotation.z).toBe(0);
  });
});
