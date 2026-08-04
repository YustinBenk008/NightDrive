import type { GameAudioEngine } from '@/audio/engine/GameAudioEngine';

export interface AudioUnlockResult {
  readonly unlocked: boolean;
  readonly reason: 'running' | 'suspended' | 'not-initialized' | 'error';
}

/**
 * Coordinates the single user-gesture unlock of the audio engine.
 *
 * Browsers block WebAudio until a user interaction; the unlock screen button
 * calls {@link unlock} from its click handler so `resume()` runs inside the
 * gesture. Never throws: a blocked context is reported back to the UI so the
 * game can keep running visually.
 */
export class AudioUnlockController {
  private readonly engine: GameAudioEngine;
  private unlocked = false;

  constructor(engine: GameAudioEngine) {
    this.engine = engine;
  }

  /** Returns true when the engine reports a reproducible context. */
  async unlock(): Promise<AudioUnlockResult> {
    if (this.unlocked) return { unlocked: true, reason: 'running' };
    const ok = await this.engine.unlock();
    if (ok) {
      this.unlocked = true;
      return { unlocked: true, reason: 'running' };
    }
    if (this.engine.getState() === 'uninitialized') {
      return { unlocked: false, reason: 'not-initialized' };
    }
    return { unlocked: false, reason: 'suspended' };
  }

  isUnlocked(): boolean {
    return this.unlocked;
  }

  reset(): void {
    this.unlocked = false;
  }
}
