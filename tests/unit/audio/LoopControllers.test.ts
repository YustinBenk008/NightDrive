import { describe, expect, it } from 'vitest';
import { RoadNoiseController } from '@/audio/vehicle/RoadNoiseController';
import { WindAudioController } from '@/audio/vehicle/WindAudioController';
import { TireAudioController } from '@/audio/vehicle/TireAudioController';
import { AudioAssetLoader } from '@/audio/AudioAssetLoader';
import { defaultAudioConfig } from '@/config/audioConfig';
import type { VehicleMotionState } from '@/vehicle/VehicleMotionState';
import { zeroVehicleMotionState } from '@/vehicle/VehicleMotionState';
import type { WheelStateData } from '@/vehicle/WheelState';
import { zeroWheelState } from '@/vehicle/WheelState';
import { FakeAudioEngine, FakeLoopSound } from './fakes';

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

describe('RoadNoiseController', () => {
  it('rises with speed and saturates', async () => {
    const controller = new RoadNoiseController(defaultAudioConfig.road);
    const engine = new FakeAudioEngine();
    const loader = new AudioAssetLoader(engine);
    await controller.initialize(loader, '/audio/road.wav');
    const sound = engine.loopSounds.get('road') ?? new FakeLoopSound();
    controller.start();

    controller.update(motion({ speedMetersPerSecond: 0 }), wheels(4), 1, 'driver');
    const quiet = controller.getVolume();
    for (let i = 0; i < 60; i++) {
      controller.update(motion({ speedMetersPerSecond: 40 }), wheels(4), 1 / 60, 'driver');
    }
    const loud = controller.getVolume();
    expect(quiet).toBeLessThan(loud);
    expect(loud).toBeLessThanOrEqual(defaultAudioConfig.road.maxVolume * 1.001);
    expect(sound.volume).toBeCloseTo(controller.getVolume(), 5);
  });

  it('reduces volume while airborne', async () => {
    const controller = new RoadNoiseController(defaultAudioConfig.road);
    const engine = new FakeAudioEngine();
    const loader = new AudioAssetLoader(engine);
    await controller.initialize(loader, '/audio/road.wav');
    controller.start();

    const airborne = wheels(4);
    airborne[0] = { ...zeroWheelState(), contact: false };
    airborne[1] = { ...zeroWheelState(), contact: false };

    for (let i = 0; i < 60; i++) {
      controller.update(
        motion({ speedMetersPerSecond: 40, groundedWheelCount: 2 }),
        airborne,
        1 / 60,
        'driver',
      );
    }
    const airborneVolume = controller.getVolume();

    for (let i = 0; i < 60; i++) {
      controller.update(
        motion({ speedMetersPerSecond: 40, groundedWheelCount: 4 }),
        wheels(4),
        1 / 60,
        'driver',
      );
    }
    const groundedVolume = controller.getVolume();
    expect(airborneVolume).toBeLessThan(groundedVolume);
  });

  it('is quieter in chase mode', async () => {
    const controller = new RoadNoiseController(defaultAudioConfig.road);
    const engine = new FakeAudioEngine();
    const loader = new AudioAssetLoader(engine);
    await controller.initialize(loader, '/audio/road.wav');
    controller.start();

    for (let i = 0; i < 60; i++) {
      controller.update(motion({ speedMetersPerSecond: 40 }), wheels(4), 1 / 60, 'chase');
    }
    const chase = controller.getVolume();
    for (let i = 0; i < 60; i++) {
      controller.update(motion({ speedMetersPerSecond: 40 }), wheels(4), 1 / 60, 'driver');
    }
    const driver = controller.getVolume();
    expect(chase).toBeLessThan(driver);
  });

  it('tracks a missing asset without crashing', async () => {
    const controller = new RoadNoiseController(defaultAudioConfig.road);
    const engine = new FakeAudioEngine();
    engine.loopNullIds.add('road');
    const loader = new AudioAssetLoader(engine);
    await controller.initialize(loader, '/audio/road.wav');
    controller.start();
    controller.update(motion({ speedMetersPerSecond: 40 }), wheels(4), 1 / 60, 'driver');
    expect(controller.isMissing()).toBe(true);
    expect(controller.getVolume()).toBeGreaterThan(0);
  });
});

describe('WindAudioController', () => {
  it('is silent below the start speed and quadratic above it', async () => {
    const controller = new WindAudioController(defaultAudioConfig.wind);
    const engine = new FakeAudioEngine();
    const loader = new AudioAssetLoader(engine);
    await controller.initialize(loader, '/audio/wind.wav');
    const sound = engine.loopSounds.get('wind') ?? new FakeLoopSound();
    controller.start();

    controller.update(motion({ speedMetersPerSecond: 5 }), 1, 'chase');
    expect(controller.getVolume()).toBe(0);

    for (let i = 0; i < 300; i++) {
      controller.update(motion({ speedMetersPerSecond: 45 }), 1 / 60, 'chase');
    }
    expect(controller.getVolume()).toBeGreaterThan(defaultAudioConfig.wind.maxVolume * 0.95);
    expect(controller.getVolume()).toBeLessThanOrEqual(defaultAudioConfig.wind.maxVolume * 1.001);
    expect(sound.volume).toBeCloseTo(controller.getVolume(), 5);
  });

  it('is stronger from the chase camera than the cabin', async () => {
    const controller = new WindAudioController(defaultAudioConfig.wind);
    const engine = new FakeAudioEngine();
    const loader = new AudioAssetLoader(engine);
    await controller.initialize(loader, '/audio/wind.wav');
    controller.start();

    for (let i = 0; i < 60; i++) {
      controller.update(motion({ speedMetersPerSecond: 30 }), 1 / 60, 'chase');
    }
    const chase = controller.getVolume();
    for (let i = 0; i < 60; i++) {
      controller.update(motion({ speedMetersPerSecond: 30 }), 1 / 60, 'driver');
    }
    const driver = controller.getVolume();
    expect(driver).toBeLessThan(chase);
  });
});

describe('TireAudioController', () => {
  it('screeches when lateral slip is high', async () => {
    const controller = new TireAudioController(defaultAudioConfig.tire);
    const engine = new FakeAudioEngine();
    const loader = new AudioAssetLoader(engine);
    await controller.initialize(loader, '/audio/tire.wav');
    const sound = engine.loopSounds.get('tire-screech') ?? new FakeLoopSound();
    controller.start();

    for (let i = 0; i < 60; i++) {
      controller.update(motion({ speedMetersPerSecond: 20 }), wheels(4, 8), 1 / 60, 'driver');
    }
    expect(controller.getVolume()).toBeGreaterThan(0);
    expect(controller.getSlip()).toBeCloseTo(8, 5);
    expect(sound.volume).toBeCloseTo(controller.getVolume(), 5);
  });

  it('stays quiet at low speed or while airborne', async () => {
    const controller = new TireAudioController(defaultAudioConfig.tire);
    const engine = new FakeAudioEngine();
    const loader = new AudioAssetLoader(engine);
    await controller.initialize(loader, '/audio/tire.wav');
    controller.start();

    controller.update(motion({ speedMetersPerSecond: 0 }), wheels(4, 8), 1, 'driver');
    expect(controller.getVolume()).toBe(0);

    const airborne = wheels(4, 8).map((wheel) => ({ ...wheel, contact: false }));
    controller.update(
      motion({ speedMetersPerSecond: 20, groundedWheelCount: 0 }),
      airborne,
      1,
      'driver',
    );
    expect(controller.getVolume()).toBe(0);
  });

  it('handbrake adds a volume boost', async () => {
    const controller = new TireAudioController(defaultAudioConfig.tire);
    const engine = new FakeAudioEngine();
    const loader = new AudioAssetLoader(engine);
    await controller.initialize(loader, '/audio/tire.wav');
    controller.start();

    for (let i = 0; i < 60; i++) {
      controller.update(motion({ speedMetersPerSecond: 20 }), wheels(4, 0.5), 1 / 60, 'driver');
    }
    const noBoost = controller.getVolume();

    for (let i = 0; i < 60; i++) {
      controller.update(
        motion({ speedMetersPerSecond: 20, handbrake: true }),
        wheels(4, 0.5),
        1 / 60,
        'driver',
      );
    }
    const boosted = controller.getVolume();
    expect(boosted).toBeGreaterThan(noBoost);
  });
});
