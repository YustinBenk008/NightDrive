import { describe, expect, it } from 'vitest';
import {
  CollisionAudioController,
  detectImpactIntensity,
} from '@/audio/vehicle/CollisionAudioController';
import { AudioAssetLoader } from '@/audio/AudioAssetLoader';
import { defaultAudioConfig } from '@/config/audioConfig';
import type { CollisionImpactSample } from '@/audio/vehicle/CollisionAudioController';
import { FakeAudioEngine } from './fakes';

function sample(overrides: Partial<CollisionImpactSample>): CollisionImpactSample {
  return {
    previousVelocity: { x: 20, y: 0, z: 0 },
    currentVelocity: { x: 0, y: 0, z: 0 },
    dt: 1 / 60,
    braking: false,
    grounded: true,
    ...overrides,
  };
}

describe('detectImpactIntensity', () => {
  it('maps a strong horizontal deceleration to intensity', () => {
    const intensity = detectImpactIntensity(sample({}), defaultAudioConfig.collision);
    const decel = 20 / (1 / 60);
    const span =
      defaultAudioConfig.collision.maxDeceleration - defaultAudioConfig.collision.minDeceleration;
    const expected = Math.min(
      Math.max((decel - defaultAudioConfig.collision.minDeceleration) / span, 0),
      1,
    );
    expect(intensity).toBeCloseTo(expected, 5);
  });

  it('returns zero when airborne', () => {
    expect(detectImpactIntensity(sample({ grounded: false }), defaultAudioConfig.collision)).toBe(
      0,
    );
  });

  it('ignores braking deceleration below the credit threshold', () => {
    const credit = defaultAudioConfig.collision.minDeceleration * (1 / 60);
    const prev = { x: 30, y: 0, z: 0 };
    const curr = { x: 30 - credit, y: 0, z: 0 };
    const intensity = detectImpactIntensity(
      sample({ previousVelocity: prev, currentVelocity: curr, braking: true }),
      defaultAudioConfig.collision,
    );
    expect(intensity).toBe(0);
  });

  it('returns zero for non-finite input', () => {
    expect(
      detectImpactIntensity(
        sample({ previousVelocity: { x: Number.NaN, y: 0, z: 0 } }),
        defaultAudioConfig.collision,
      ),
    ).toBe(0);
  });
});

async function setup(): Promise<{
  controller: CollisionAudioController;
  sounds: { c1: number; c2: number };
}> {
  const controller = new CollisionAudioController(defaultAudioConfig.collision);
  const engine = new FakeAudioEngine();
  const loader = new AudioAssetLoader(engine);
  await controller.initialize(loader, ['/audio/c1.wav', '/audio/c2.wav']);
  const c1 = engine.oneShotSounds.get('collision-1');
  const c2 = engine.oneShotSounds.get('collision-2');
  return {
    controller,
    sounds: { c1: c1 ? c1.playCalls.length : 0, c2: c2 ? c2.playCalls.length : 0 },
  };
}

describe('CollisionAudioController', () => {
  it('plays an impact burst above the threshold', async () => {
    const { controller } = await setup();
    controller.advanceTime(5);
    const played = controller.registerImpact(0.8);
    expect(played).toBe(true);
    expect(controller.getSnapshot().totalImpacts).toBe(1);
  });

  it('respects the cooldown window', async () => {
    const { controller } = await setup();
    controller.advanceTime(5);
    controller.registerImpact(0.8);
    const second = controller.registerImpact(0.8);
    expect(second).toBe(false);
    expect(controller.getSnapshot().cooldownActive).toBe(true);

    controller.advanceTime(0.6);
    controller.update(
      sample({ previousVelocity: { x: 1, y: 0, z: 0 }, currentVelocity: { x: 1, y: 0, z: 0 } }),
    );
    expect(controller.getSnapshot().cooldownActive).toBe(false);
  });

  it('caps simultaneous instances', async () => {
    const controller = new CollisionAudioController(defaultAudioConfig.collision);
    const engine = new FakeAudioEngine();
    const loader = new AudioAssetLoader(engine);
    await controller.initialize(loader, ['/audio/c1.wav', '/audio/c2.wav']);
    const c1 = engine.oneShotSounds.get('collision-1');
    const c2 = engine.oneShotSounds.get('collision-2');
    if (c1) c1.active = defaultAudioConfig.collision.maxSimultaneous;
    if (c2) c2.active = 0;
    controller.advanceTime(5);
    const played = controller.registerImpact(0.9);
    expect(played).toBe(false);
  });

  it('varies pitch deterministically between bursts', async () => {
    const controller = new CollisionAudioController(defaultAudioConfig.collision);
    const engine = new FakeAudioEngine();
    const loader = new AudioAssetLoader(engine);
    await controller.initialize(loader, ['/audio/c1.wav', '/audio/c2.wav']);
    const c1 = engine.oneShotSounds.get('collision-1');
    const c2 = engine.oneShotSounds.get('collision-2');
    controller.advanceTime(5);
    controller.registerImpact(0.5);
    controller.advanceTime(5);
    controller.registerImpact(0.5);
    const pitchA = c1?.playCalls[0]?.playbackRate ?? 0;
    const pitchB = c2?.playCalls[0]?.playbackRate ?? 0;
    expect(pitchA).not.toBe(pitchB);
  });

  it('ignores sub-threshold impacts via detectImpactIntensity', async () => {
    const { controller } = await setup();
    controller.advanceTime(5);
    controller.registerImpact(0);
    controller.update(
      sample({ previousVelocity: { x: 0.2, y: 0, z: 0 }, currentVelocity: { x: 0, y: 0, z: 0 } }),
    );
    expect(controller.getSnapshot().totalImpacts).toBe(0);
  });

  it('missing sounds degrade to zero simultaneous and no play', async () => {
    const controller = new CollisionAudioController(defaultAudioConfig.collision);
    const engine = new FakeAudioEngine();
    engine.oneShotNullIds.add('collision-1');
    engine.oneShotNullIds.add('collision-2');
    const loader = new AudioAssetLoader(engine);
    await controller.initialize(loader, ['/audio/c1.wav', '/audio/c2.wav']);
    expect(controller.hasSounds).toBe(false);
    controller.advanceTime(5);
    expect(controller.registerImpact(0.9)).toBe(false);
  });
});
