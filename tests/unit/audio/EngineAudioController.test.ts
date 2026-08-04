import { describe, expect, it } from 'vitest';
import { EngineAudioController } from '@/audio/vehicle/EngineAudioController';
import { AudioAssetLoader } from '@/audio/AudioAssetLoader';
import { defaultAudioConfig } from '@/config/audioConfig';
import type { EngineAudioState } from '@/audio/vehicle/EngineAudioState';
import { FakeAudioEngine, FakeLoopSound } from './fakes';

function engineState(overrides: Partial<EngineAudioState>): EngineAudioState {
  return {
    normalizedRpm: 0.3,
    estimatedRpm: 2100,
    throttle: 0,
    load: 0,
    moving: true,
    reversing: false,
    ...overrides,
  };
}

async function setup(): Promise<{
  controller: EngineAudioController;
  engine: FakeAudioEngine;
  sounds: Map<string, FakeLoopSound>;
}> {
  const controller = new EngineAudioController(defaultAudioConfig.engine);
  const engine = new FakeAudioEngine();
  const loader = new AudioAssetLoader(engine);
  await controller.initialize(loader, (id) => `/audio/engine-${id}.wav`);
  const sounds = new Map<string, FakeLoopSound>();
  for (const layer of defaultAudioConfig.engine.layers) {
    const sound = engine.loopSounds.get(`engine-${layer.id}`);
    if (sound) sounds.set(layer.id, sound);
  }
  return { controller, engine, sounds };
}

describe('EngineAudioController', () => {
  it('loads every configured layer', async () => {
    const { controller } = await setup();
    expect(controller.activeLayerCount).toBe(defaultAudioConfig.engine.layers.length);
  });

  it('marks missing layers without throwing', async () => {
    const controller = new EngineAudioController(defaultAudioConfig.engine);
    const engine = new FakeAudioEngine();
    engine.loopNullIds.add('engine-idle');
    const loader = new AudioAssetLoader(engine);
    await controller.initialize(loader, (id) => `/audio/engine-${id}.wav`);
    expect(controller.activeLayerCount).toBe(defaultAudioConfig.engine.layers.length - 1);
    expect(controller.getSnapshot().missingLayers).toContain('idle');
  });

  it('start plays every layer exactly once and setEnabled is idempotent', async () => {
    const { controller, sounds } = await setup();
    controller.start();
    controller.start();
    for (const sound of sounds.values()) {
      expect(sound.isPlaying).toBe(true);
    }
    controller.setEnabled(true);
    controller.setEnabled(true);
    expect(sounds.get('idle')?.isPlaying).toBe(true);
  });

  it('pause and resume gate the loops', async () => {
    const { controller, sounds } = await setup();
    controller.start();
    controller.pause();
    for (const sound of sounds.values()) {
      expect(sound.isPlaying).toBe(false);
    }
    controller.resume();
    expect(sounds.get('idle')?.isPlaying).toBe(true);
  });

  it('crossfades volumes toward the computed gains', async () => {
    const { controller, sounds } = await setup();
    controller.start();
    const state = engineState({ normalizedRpm: 0.55, moving: true });
    for (let i = 0; i < 120; i++) {
      controller.update(state, 1 / 60, 'driver');
    }
    const snapshot = controller.getSnapshot();
    expect(snapshot.dominantLayer).toBe('mid');
    expect(snapshot.gainSum).toBeLessThanOrEqual(1.0001);
    const mid = sounds.get('mid');
    expect(mid?.volume).toBeGreaterThan(0);
    expect(mid?.playbackRate).toBeGreaterThan(0.99);
  });

  it('applies the driver camera attenuation', async () => {
    const { controller, sounds } = await setup();
    controller.start();
    const state = engineState({ normalizedRpm: 0.55, moving: true });
    for (let i = 0; i < 120; i++) {
      controller.update(state, 1 / 60, 'chase');
    }
    const chaseVolume = sounds.get('mid')?.volume ?? 0;
    for (let i = 0; i < 120; i++) {
      controller.update(state, 1 / 60, 'driver');
    }
    const driverVolume = sounds.get('mid')?.volume ?? 0;
    expect(driverVolume).toBeLessThan(chaseVolume);
  });

  it('stop silences and deactivates, resume is a no-op', async () => {
    const { controller, sounds } = await setup();
    controller.start();
    controller.stop();
    for (const sound of sounds.values()) {
      expect(sound.isPlaying).toBe(false);
    }
    controller.resume();
    expect(sounds.get('idle')?.isPlaying).toBe(false);
  });

  it('dispose releases every loop sound', async () => {
    const { controller, sounds } = await setup();
    controller.dispose();
    for (const sound of sounds.values()) {
      expect(sound.disposeCount).toBe(1);
    }
  });
});
