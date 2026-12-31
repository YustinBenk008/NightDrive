import type {
  GameAudioEngine,
  GameLoopSound,
  GameLoopSoundDescriptor,
  GameOneShotSound,
  GameOneShotSoundDescriptor,
} from '@/audio/engine/GameAudioEngine';

export interface LoadedAssetInfo {
  readonly kind: 'loop' | 'oneShot';
  readonly id: string;
  readonly url: string;
  readonly ok: boolean;
}

function resolveAssetUrl(url: string): string {
  if (!url.startsWith('/')) return url;
  const base = import.meta.env.BASE_URL || '/';
  if (base === '/') return url;
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}${url.slice(1)}`;
}

/**
 * Loads audio resources through the engine adapter with graceful failure.
 *
 * Each URL is attempted at most once per engine instance and cached. A failed
 * asset is recorded and reported to debug telemetry without blocking the
 * application or the audio bus it belonged to. There are deliberately no
 * retry loops — a missing placeholder is never an error.
 */
export class AudioAssetLoader {
  private readonly engine: GameAudioEngine;
  private readonly loopCache = new Map<string, Promise<GameLoopSound | null>>();
  private readonly oneShotCache = new Map<string, Promise<GameOneShotSound | null>>();
  private readonly failed = new Map<string, string>();
  private readonly loaded = new Map<string, LoadedAssetInfo>();

  constructor(engine: GameAudioEngine) {
    this.engine = engine;
  }

  getFailedAssets(): ReadonlyMap<string, string> {
    return this.failed;
  }

  getLoadedCount(): number {
    return this.loaded.size;
  }

  getLoadedAssets(): ReadonlyMap<string, LoadedAssetInfo> {
    return this.loaded;
  }

  isFormatSupported(url: string): boolean {
    const dot = url.lastIndexOf('.');
    if (dot < 0) return false;
    return this.engine.isFormatValid(url.slice(dot + 1).split('?')[0] ?? '');
  }

  loadLoop(descriptor: GameLoopSoundDescriptor): Promise<GameLoopSound | null> {
    const key = descriptor.url;
    const cached = this.loopCache.get(key);
    if (cached) return cached;
    if (this.isFormatSupported(key) === false) {
      this.failed.set(key, `Unsupported format for ${key}`);
      return Promise.resolve(null);
    }
    const resolvedUrl = resolveAssetUrl(descriptor.url);
    const promise = this.engine
      .createLoopSound(
        resolvedUrl === descriptor.url ? descriptor : { ...descriptor, url: resolvedUrl },
      )
      .then((sound) => {
        this.loaded.set(key, { kind: 'loop', id: descriptor.id, url: key, ok: true });
        return sound;
      })
      .catch((err: unknown) => {
        this.failed.set(key, err instanceof Error ? err.message : String(err));
        return null;
      });
    this.loopCache.set(key, promise);
    return promise;
  }

  loadOneShot(descriptor: GameOneShotSoundDescriptor): Promise<GameOneShotSound | null> {
    const key = descriptor.url;
    const cached = this.oneShotCache.get(key);
    if (cached) return cached;
    if (this.isFormatSupported(key) === false) {
      this.failed.set(key, `Unsupported format for ${key}`);
      return Promise.resolve(null);
    }
    const resolvedUrl = resolveAssetUrl(descriptor.url);
    const promise = this.engine
      .createOneShotSound(
        resolvedUrl === descriptor.url ? descriptor : { ...descriptor, url: resolvedUrl },
      )
      .then((sound) => {
        this.loaded.set(key, { kind: 'oneShot', id: descriptor.id, url: key, ok: true });
        return sound;
      })
      .catch((err: unknown) => {
        this.failed.set(key, err instanceof Error ? err.message : String(err));
        return null;
      });
    this.oneShotCache.set(key, promise);
    return promise;
  }

  clearFailed(): void {
    this.failed.clear();
  }

  dispose(): void {
    this.loopCache.clear();
    this.oneShotCache.clear();
    this.failed.clear();
    this.loaded.clear();
  }
}
