/**
 * Audio runtime state machine.
 *
 * The audio system mirrors the application lifecycle but is allowed to stay
 * "locked" when the browser blocks autoplay. All transitions go through
 * {@link canTransitionAudioState} so invalid jumps are rejected and no state
 * is treated as fatal merely because the browser suspended the context.
 */

export type AudioRuntimeState =
  'uninitialized' | 'initializing' | 'locked' | 'running' | 'suspended' | 'error' | 'disposed';

const AUDIO_STATE_TRANSITIONS: Record<AudioRuntimeState, readonly AudioRuntimeState[]> = {
  uninitialized: ['initializing', 'disposed', 'error'],
  initializing: ['locked', 'running', 'suspended', 'error', 'disposed'],
  locked: ['running', 'suspended', 'error', 'disposed'],
  running: ['suspended', 'error', 'disposed'],
  suspended: ['running', 'error', 'disposed'],
  error: ['initializing', 'disposed'],
  disposed: ['initializing'],
};

export function canTransitionAudioState(from: AudioRuntimeState, to: AudioRuntimeState): boolean {
  const allowed = AUDIO_STATE_TRANSITIONS[from];
  return allowed !== undefined && allowed.includes(to);
}

export function describeAudioState(state: AudioRuntimeState): string {
  switch (state) {
    case 'uninitialized':
      return 'Not initialized';
    case 'initializing':
      return 'Initializing';
    case 'locked':
      return 'Awaiting user interaction';
    case 'running':
      return 'Running';
    case 'suspended':
      return 'Suspended';
    case 'error':
      return 'Error';
    case 'disposed':
      return 'Disposed';
  }
}

/** State that should be treated as "audio output is possible". */
export function isAudioReproducible(state: AudioRuntimeState): boolean {
  return state === 'running';
}

/** States in which the unlock screen should remain visible. */
export function isAudioAwaitingUnlock(state: AudioRuntimeState): boolean {
  return state === 'locked';
}
