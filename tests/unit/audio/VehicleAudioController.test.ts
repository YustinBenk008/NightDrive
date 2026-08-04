import { describe, expect, it } from 'vitest';
import { VehicleAudioController } from '@/audio/vehicle/VehicleAudioController';
import { AudioAssetLoader } from '@/audio/AudioAssetLoader';
import { defaultAudioConfig } from '@/config/audioConfig';
import type { VehicleAudioTelemetry } from '@/audio/vehicle/VehicleAudioController';
import type { VehicleMotionState } from '@/vehicle/VehicleMotionState';
import { zeroVehicleMotionState } from '@/vehicle/VehicleMotionState';
import type { WheelStateData } from '@/vehicle/WheelState';
import { zeroWheelState } from '@/vehicle/WheelState';
import { FakeAudioEngine } from './fakes';

function motion(overrides: Partial<VehicleMotionState>): VehicleMotionState {
  return { ...zeroVehicleMotionState(), ...overrides };
}

function wheels(count: number, lateralSpeed = 0): WheelStateData[] {
  return Array.from({ length: count }, () => ({
    ...zeroWheelState(),
    contact: true,
    lateralSpeed,
  }));
}

function telemetry(overrides: Partial<VehicleAudioTelemetry>): VehicleAudioTelemetry {
  return {
    motion: motion({ speedMetersPerSecond: 20, direction: 'forward', groundedWheelCount: 4 }),
    wheelStates: wheels(4),
    input: { throttle: 0.4, brake: 0, handbrake: false },
    cameraMode: 'driver',
    velocity: { x: 20, y: 0, z: 0 },
    ...overrides,
  };
}

async function setup(): Promise<{ controller: VehicleAudioController }> {
  const controller = new VehicleAudioController(defaultAudioConfig);
  const engine = new FakeAudioEngine();
  const loader = new AudioAssetLoader(engine);
  await controller.initialize(loader);
  controller.start();
  return { controller };
}

describe('VehicleAudioController', () => {
  it('derives engine RPM from the shared telemetry', async () => {
    const { controller } = await setup();
    controller.update(telemetry({}), 1 / 60, 0);
    const snapshot = controller.getSnapshot();
    expect(snapshot.estimatedRpm).toBeGreaterThan(defaultAudioConfig.engine.idleRpm);
    expect(snapshot.throttle).toBeCloseTo(0.4, 5);
    expect(snapshot.moving).toBe(true);
    expect(snapshot.cameraMode).toBe('driver');
  });

  it('drives road and wind volume with speed', async () => {
    const { controller } = await setup();
    for (let i = 0; i < 120; i++) {
      controller.update(
        telemetry({ motion: motion({ speedMetersPerSecond: 40, groundedWheelCount: 4 }) }),
        1 / 60,
        i / 60,
      );
    }
    const snapshot = controller.getSnapshot();
    expect(snapshot.roadVolume).toBeGreaterThan(0);
    expect(snapshot.windVolume).toBeGreaterThan(0);
  });

  it('registers an impact on a hard deceleration', async () => {
    const { controller } = await setup();
    controller.update(
      telemetry({
        motion: motion({ speedMetersPerSecond: 30, groundedWheelCount: 4 }),
        velocity: { x: 30, y: 0, z: 0 },
      }),
      1 / 60,
      1,
    );
    controller.update(
      telemetry({
        motion: motion({ speedMetersPerSecond: 0, groundedWheelCount: 4 }),
        velocity: { x: 0, y: 0, z: 0 },
      }),
      1 / 60,
      1.5,
    );
    const snapshot = controller.getSnapshot();
    expect(snapshot.impactCount).toBeGreaterThan(0);
  });

  it('resetSensing prevents double-counting across a reset', async () => {
    const { controller } = await setup();
    controller.update(telemetry({ velocity: { x: 20, y: 0, z: 0 } }), 1 / 60, 0);
    controller.resetSensing();
    controller.update(telemetry({ velocity: { x: 0, y: 0, z: 0 } }), 1 / 60, 0.5);
    expect(controller.getSnapshot().impactCount).toBe(0);
  });

  it('pause, resume and stop gate the lifecycle', async () => {
    const { controller } = await setup();
    controller.pause();
    controller.resume();
    controller.stop();
    expect(controller.getSnapshot().cameraMode).toBe('driver');
  });
});
