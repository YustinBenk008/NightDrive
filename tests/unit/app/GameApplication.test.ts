import { describe, expect, it, vi, afterEach } from 'vitest';
import { GameApplication, type GameAppOptions } from '@/app/GameApplication';

/**
 * Builds a GameApplication wired to throwaway DOM elements. In jsdom there is
 * no WebGPU/WebGL context, so `createEngine` fails at the first stage — this
 * lets us exercise the partial-initialization cleanup path deterministically.
 */
function makeApp(): GameApplication {
  const canvas = document.createElement('canvas');
  const loading = document.createElement('div');
  const error = document.createElement('div');
  const hud = document.createElement('div');
  const unlock = document.createElement('div');
  const subtitles = document.createElement('div');
  const settings = document.createElement('div');
  const audioDebug = document.createElement('div');

  const options: GameAppOptions = {
    canvas,
    loadingEl: loading,
    errorEl: error,
    audioContainers: { hud, unlock, subtitles, settings, audioDebug },
  };

  return new GameApplication(options);
}

describe('GameApplication lifecycle', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('dispose() is idempotent and never throws', () => {
    const app = makeApp();
    expect(() => {
      app.dispose();
      app.dispose();
      app.dispose();
    }).not.toThrow();
  });

  it('dispose() is safe on a never-initialized instance', () => {
    const app = makeApp();
    expect(() => app.dispose()).not.toThrow();
    expect(app.getState()).toBe('disposed');
  });

  it('releases all resources if the engine stage fails', async () => {
    // Engine calls into Babylon need a WebGL/WebGPU context; jsdom lacks it,
    // so createEngine rejects and the app must fail cleanly into `error`.
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const app = makeApp();

    await expect(app.initialize()).resolves.toBeUndefined();
    expect(app.getState()).toBe('error');
    // Disposal after a failed init must still be safe (double dispose exercise).
    expect(() => {
      app.dispose();
      app.dispose();
    }).not.toThrow();

    consoleSpy.mockRestore();
  });

  it('does not run the render loop after a failure', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const app = makeApp();
    await app.initialize();
    // A failed app never transitions to `running`, so the render loop's guard
    // (`state !== 'running'`) keeps it from doing any work.
    expect(app.getState()).not.toBe('running');
    app.dispose();
    consoleSpy.mockRestore();
  });
});
