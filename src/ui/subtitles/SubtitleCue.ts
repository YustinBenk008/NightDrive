export interface SubtitleCue {
  readonly id: string;
  readonly text: string;
  readonly speaker: string | null;
  /** Cue start time in seconds (visual elapsed time). */
  readonly start: number;
  readonly duration: number;
  readonly priority: number;
}

export interface SubtitleCueBundle {
  readonly activeCue: SubtitleCue | null;
  readonly queuedCount: number;
}

/** Selects the cue that should be shown right now. */
export function selectActiveCue(cues: readonly SubtitleCue[], time: number): SubtitleCue | null {
  let best: SubtitleCue | null = null;
  for (const cue of cues) {
    if (cue.start > time || time >= cue.start + cue.duration) continue;
    if (
      !best ||
      cue.priority > best.priority ||
      (cue.priority === best.priority && cue.start > best.start)
    ) {
      best = cue;
    }
  }
  return best;
}
