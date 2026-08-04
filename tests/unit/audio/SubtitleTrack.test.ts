import { describe, expect, it } from 'vitest';
import { createDemoSubtitleTrack, SubtitleTrack } from '@/ui/subtitles/SubtitleTrack';
import { selectActiveCue } from '@/ui/subtitles/SubtitleCue';
import type { SubtitleCue } from '@/ui/subtitles/SubtitleCue';

const cues: readonly SubtitleCue[] = [
  { id: 'a', text: 'A', speaker: 'Tú', start: 0, duration: 5, priority: 1 },
  { id: 'b', text: 'B', speaker: null, start: 3, duration: 5, priority: 2 },
  { id: 'c', text: 'C', speaker: null, start: 10, duration: 4, priority: 1 },
];

describe('selectActiveCue', () => {
  it('returns the active cue at a time', () => {
    expect(selectActiveCue(cues, 1)?.id).toBe('a');
    expect(selectActiveCue(cues, 12)?.id).toBe('c');
  });

  it('returns null outside any cue window', () => {
    expect(selectActiveCue(cues, 8.5)).toBeNull();
    expect(selectActiveCue(cues, 100)).toBeNull();
  });

  it('prefers higher priority on overlap', () => {
    expect(selectActiveCue(cues, 3.5)?.id).toBe('b');
  });

  it('prefers the latest start when priorities are equal', () => {
    const equal: readonly SubtitleCue[] = [
      { id: 'x', text: 'X', speaker: null, start: 2, duration: 6, priority: 1 },
      { id: 'y', text: 'Y', speaker: null, start: 4, duration: 6, priority: 1 },
    ];
    expect(selectActiveCue(equal, 5)?.id).toBe('y');
  });
});

describe('SubtitleTrack', () => {
  it('advances the clock and reports the active cue', () => {
    const track = new SubtitleTrack(cues);
    const first = track.update(0.5);
    expect(first?.id).toBe('a');
    const second = track.update(3.5);
    expect(second?.id).toBe('b');
    expect(track.getTrackTime()).toBeCloseTo(4, 5);
  });

  it('restart rewinds the clock', () => {
    const track = new SubtitleTrack(cues);
    track.update(12);
    expect(track.getTrackTime()).toBeCloseTo(12, 5);
    track.restart();
    expect(track.getTrackTime()).toBe(0);
  });

  it('sorts cues by start time regardless of input order', () => {
    const shuffled: readonly SubtitleCue[] = [...cues].reverse();
    const track = new SubtitleTrack(shuffled);
    const sorted = track.getCues();
    expect(sorted[0]?.start).toBe(0);
    expect(sorted[2]?.start).toBe(10);
    expect(track.hasCues).toBe(true);
  });

  it('the demo track contains drive and spatial cues', () => {
    const demo = createDemoSubtitleTrack();
    expect(demo.length).toBeGreaterThan(0);
    expect(demo[0]?.speaker).toBe('Tú');
  });
});
