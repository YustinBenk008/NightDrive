import { describe, expect, it } from 'vitest';
import { AudioLifecycleController } from '@/audio/AudioLifecycleController';
import { FakeAudioEngine } from './fakes';

function setHidden(hidden: boolean): void {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('AudioLifecycleController', () => {
  it('suspends the engine when the document is hidden', () => {
    const engine = new FakeAudioEngine();
    engine.initialize();
    const controller = new AudioLifecycleController(engine);
    setHidden(true);
    expect(engine.suspendCount).toBe(1);
    controller.dispose();
  });

  it('resumes the engine when the document becomes visible', () => {
    const engine = new FakeAudioEngine();
    engine.initialize();
    const controller = new AudioLifecycleController(engine);
    setHidden(true);
    setHidden(false);
    expect(engine.suspendCount).toBe(1);
    expect(engine.resumeCount).toBe(1);
    controller.dispose();
  });

  it('stops reacting after dispose', () => {
    const engine = new FakeAudioEngine();
    engine.initialize();
    const controller = new AudioLifecycleController(engine);
    controller.dispose();
    setHidden(true);
    expect(engine.suspendCount).toBe(0);
  });
});
