import type { GameAudioEngine } from '@/audio/engine/GameAudioEngine';

/**
 * Suspends and resumes the audio engine with the document's visibility.
 *
 * When the tab is hidden the browser may throttle or suspend WebAudio; we
 * mirror that explicitly so the game's audio state stays truthful. Resume is
 * attempted on return and, if blocked again, the unlock screen may reappear.
 */
export class AudioLifecycleController {
  private readonly engine: GameAudioEngine;
  private readonly onVisibility: () => void;

  constructor(engine: GameAudioEngine) {
    this.engine = engine;
    this.onVisibility = (): void => {
      if (document.hidden) {
        void this.engine.suspend();
      } else {
        void this.engine.resume();
      }
    };
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  dispose(): void {
    document.removeEventListener('visibilitychange', this.onVisibility);
  }
}
