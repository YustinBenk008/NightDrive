import type { AudioConfig } from '@/audio/AudioConfig';
import type { SubtitleCue } from '@/ui/subtitles/SubtitleCue';
import type { SubtitleCueBundle } from '@/ui/subtitles/SubtitleCue';

export interface SubtitlePresenter {
  render(cue: SubtitleCue | null): void;
}

/**
 * Resolves the subtitle settings and the active cue from a track, then hands
 * the rendered result to a presenter. Kept UI-agnostic so it is testable
 * without the DOM.
 */
export class SubtitleController {
  private readonly config: AudioConfig;
  private readonly presenter: SubtitlePresenter;
  private current: SubtitleCue | null = null;

  constructor(config: AudioConfig, presenter: SubtitlePresenter) {
    this.config = config;
    this.presenter = presenter;
  }

  /** Refreshes the presenter based on the settings and the active cue. */
  present(cue: SubtitleCue | null): SubtitleCueBundle {
    const settings = this.config.getSubtitleConfig();
    const show = settings.enabled && cue !== null;
    this.current = show ? cue : null;
    this.presenter.render(this.current);
    return {
      activeCue: this.current,
      queuedCount: 0,
    };
  }

  getActiveCue(): SubtitleCue | null {
    return this.current;
  }
}
