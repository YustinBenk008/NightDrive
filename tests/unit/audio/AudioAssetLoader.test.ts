import { describe, expect, it } from 'vitest';
import { AudioAssetLoader } from '@/audio/AudioAssetLoader';
import { FakeAudioEngine } from './fakes';

function setup(): { loader: AudioAssetLoader; engine: FakeAudioEngine } {
  const engine = new FakeAudioEngine();
  engine.initialize();
  const loader = new AudioAssetLoader(engine);
  return { loader, engine };
}

describe('AudioAssetLoader', () => {
  it('loads a loop sound and records it', async () => {
    const { loader } = setup();
    const sound = await loader.loadLoop({
      id: 'engine-idle',
      url: '/a.wav',
      bus: 'engine',
      loop: true,
    });
    expect(sound).not.toBeNull();
    expect(loader.getLoadedCount()).toBe(1);
  });

  it('caches repeated loads of the same url', async () => {
    const { loader, engine } = setup();
    const first = loader.loadLoop({ id: 'x', url: '/a.wav', bus: 'engine' });
    const second = loader.loadLoop({ id: 'x', url: '/a.wav', bus: 'engine' });
    expect(first).toBe(second);
    await Promise.all([first, second]);
    expect(engine.loopSounds.size).toBe(1);
  });

  it('rejects unsupported formats without contacting the engine', async () => {
    const { loader, engine } = setup();
    const sound = await loader.loadLoop({ id: 'x', url: '/a.ogg', bus: 'engine' });
    expect(sound).toBeNull();
    expect(loader.getFailedAssets().size).toBe(1);
    expect(engine.loopSounds.size).toBe(0);
  });

  it('records one-shot engine failures and returns null', async () => {
    const { loader, engine } = setup();
    engine.createOneShotFail = true;
    const sound = await loader.loadOneShot({ id: 'c', url: '/c.wav', bus: 'collisions' });
    expect(sound).toBeNull();
    expect(loader.getFailedAssets().has('/c.wav')).toBe(true);
  });

  it('records loop engine failures and returns null', async () => {
    const { loader, engine } = setup();
    engine.createLoopFail = true;
    const sound = await loader.loadLoop({ id: 'e', url: '/e.wav', bus: 'engine' });
    expect(sound).toBeNull();
    expect(loader.getFailedAssets().has('/e.wav')).toBe(true);
  });

  it('clearFailed and dispose reset state', async () => {
    const { loader, engine } = setup();
    engine.createOneShotFail = true;
    await loader.loadOneShot({ id: 'c', url: '/c.wav', bus: 'collisions' });
    loader.clearFailed();
    expect(loader.getFailedAssets().size).toBe(0);
    loader.dispose();
    expect(loader.getLoadedCount()).toBe(0);
  });

  it('isFormatSupported is delegated to the engine', () => {
    const { loader } = setup();
    expect(loader.isFormatSupported('/x.wav')).toBe(true);
    expect(loader.isFormatSupported('/x.flac')).toBe(false);
  });
});
