import { describe, expect, it } from 'vitest';
import {
  canTransitionAudioState,
  describeAudioState,
  isAudioAwaitingUnlock,
  isAudioReproducible,
} from '@/audio/AudioState';
import type { AudioRuntimeState } from '@/audio/AudioState';

describe('AudioState state machine', () => {
  it('rejects invalid transitions', () => {
    expect(canTransitionAudioState('running', 'locked')).toBe(false);
    expect(canTransitionAudioState('uninitialized', 'running')).toBe(false);
    expect(canTransitionAudioState('disposed', 'locked')).toBe(false);
    expect(canTransitionAudioState('suspended', 'locked')).toBe(false);
  });

  it('accepts valid transitions', () => {
    expect(canTransitionAudioState('uninitialized', 'initializing')).toBe(true);
    expect(canTransitionAudioState('initializing', 'locked')).toBe(true);
    expect(canTransitionAudioState('locked', 'running')).toBe(true);
    expect(canTransitionAudioState('running', 'suspended')).toBe(true);
    expect(canTransitionAudioState('suspended', 'running')).toBe(true);
    expect(canTransitionAudioState('error', 'initializing')).toBe(true);
  });

  it('treats every state as non-fatal when suspended', () => {
    expect(canTransitionAudioState('running', 'suspended')).toBe(true);
    expect(canTransitionAudioState('locked', 'suspended')).toBe(true);
  });

  it('describes every state in human terms', () => {
    const states: AudioRuntimeState[] = [
      'uninitialized',
      'initializing',
      'locked',
      'running',
      'suspended',
      'error',
      'disposed',
    ];
    for (const state of states) {
      expect(describeAudioState(state).length).toBeGreaterThan(0);
    }
  });

  it('only considers running as reproducible', () => {
    expect(isAudioReproducible('running')).toBe(true);
    expect(isAudioReproducible('suspended')).toBe(false);
    expect(isAudioReproducible('locked')).toBe(false);
    expect(isAudioReproducible('error')).toBe(false);
  });

  it('only considers locked as awaiting unlock', () => {
    expect(isAudioAwaitingUnlock('locked')).toBe(true);
    expect(isAudioAwaitingUnlock('running')).toBe(false);
    expect(isAudioAwaitingUnlock('suspended')).toBe(false);
  });
});
