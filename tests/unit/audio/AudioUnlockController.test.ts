import { describe, expect, it } from 'vitest';
import { AudioUnlockController } from '@/audio/AudioUnlockController';
import { FakeAudioEngine } from './fakes';

describe('AudioUnlockController', () => {
  it('unlocks when the engine becomes reproducible', async () => {
    const engine = new FakeAudioEngine();
    const controller = new AudioUnlockController(engine);
    const result = await controller.unlock();
    expect(result).toEqual({ unlocked: true, reason: 'running' });
    expect(controller.isUnlocked()).toBe(true);
  });

  it('is idempotent after a successful unlock', async () => {
    const engine = new FakeAudioEngine();
    const controller = new AudioUnlockController(engine);
    await controller.unlock();
    engine.unlockResult = false;
    const second = await controller.unlock();
    expect(second).toEqual({ unlocked: true, reason: 'running' });
  });

  it('reports not-initialized when the engine was never started', async () => {
    const engine = new FakeAudioEngine();
    engine.state = 'uninitialized';
    engine.unlockResult = false;
    const controller = new AudioUnlockController(engine);
    const result = await controller.unlock();
    expect(result.unlocked).toBe(false);
    expect(result.reason).toBe('not-initialized');
  });

  it('reports suspended when the browser blocks the context', async () => {
    const engine = new FakeAudioEngine();
    engine.state = 'locked';
    engine.unlockResult = false;
    const controller = new AudioUnlockController(engine);
    const result = await controller.unlock();
    expect(result).toEqual({ unlocked: false, reason: 'suspended' });
  });

  it('reset allows unlocking again', async () => {
    const engine = new FakeAudioEngine();
    const controller = new AudioUnlockController(engine);
    await controller.unlock();
    expect(controller.isUnlocked()).toBe(true);
    controller.reset();
    expect(controller.isUnlocked()).toBe(false);
    const result = await controller.unlock();
    expect(result.unlocked).toBe(true);
  });
});
