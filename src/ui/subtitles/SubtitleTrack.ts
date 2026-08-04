import type { SubtitleCue } from '@/ui/subtitles/SubtitleCue';
import { selectActiveCue } from '@/ui/subtitles/SubtitleCue';

/**
 * Demo subtitle track for the phase-5 audio feature. Drive cues appear with
 * the engine; a one-time driver remark reinforces the audio unlock step.
 */
export function createDemoSubtitleTrack(): readonly SubtitleCue[] {
  return [
    {
      id: 'demo-engine-rev',
      text: 'El motor ronronea bajo el capó.',
      speaker: 'Tú',
      start: 2,
      duration: 5,
      priority: 1,
    },
    {
      id: 'demo-road',
      text: 'El asfalto húmedo se estira hacia la oscuridad.',
      speaker: null,
      start: 10,
      duration: 6,
      priority: 1,
    },
    {
      id: 'demo-powerline',
      text: 'Un zumbido eléctrico late cerca de la carretera.',
      speaker: null,
      start: 18,
      duration: 5,
      priority: 1,
    },
  ];
}

export class SubtitleTrack {
  private readonly cues: readonly SubtitleCue[];
  private time = 0;

  constructor(cues: readonly SubtitleCue[]) {
    this.cues = [...cues].sort((a, b) => a.start - b.start);
  }

  /** Advances the track clock; returns the active cue, if any. */
  update(dt: number): SubtitleCue | null {
    this.time += dt;
    return selectActiveCue(this.cues, this.time);
  }

  /** Restarts the track clock from zero (after a vehicle reset, for example). */
  restart(): void {
    this.time = 0;
  }

  getTrackTime(): number {
    return this.time;
  }

  get hasCues(): boolean {
    return this.cues.length > 0;
  }

  getCues(): readonly SubtitleCue[] {
    return this.cues;
  }
}
