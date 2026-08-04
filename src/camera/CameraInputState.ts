/**
 * One frame of camera input: accumulated pointer look deltas in pixels plus
 * single-frame command pulses produced by `CameraInputManager`. Each pulse is
 * consumed exactly once by the camera system; treat the object as ephemeral
 * frame state and never reuse it across frames.
 */
export interface CameraInputState {
  /** Accumulated pointer X movement in CSS pixels this frame. */
  lookDeltaX: number;
  /** Accumulated pointer Y movement in CSS pixels this frame (screen space, positive is down). */
  lookDeltaY: number;
  /** Manual recenter pulse (V). */
  recenter: boolean;
  /** Cycle driver/chase mode pulse (C). */
  cycleMode: boolean;
  /** Toggle debug mode pulse (F4, development only). */
  toggleDebug: boolean;
  /** Toggle cabin anchor debug pulse (F5, development only). */
  toggleAnchorDebug: boolean;
  /** Toggle reduced-motion accessibility pulse (M). */
  toggleReducedMotion: boolean;
  /** Toggle procedural vibration pulse (N). */
  toggleVibration: boolean;
  /**
   * Toggle master-audio mute pulse (M, development only). Coexists with
   * `toggleReducedMotion` on the same key: in dev builds, M both reduces
   * motion and mutes audio (documented in docs/audio/architecture.md).
   */
  toggleAudioMute: boolean;
  /** Toggle the audio debug overlay pulse (F6, development only). */
  toggleAudioDebug: boolean;
}

/** Returns an empty one-frame camera input state. */
export function createCameraInputState(): CameraInputState {
  return {
    lookDeltaX: 0,
    lookDeltaY: 0,
    recenter: false,
    cycleMode: false,
    toggleDebug: false,
    toggleAnchorDebug: false,
    toggleReducedMotion: false,
    toggleVibration: false,
    toggleAudioMute: false,
    toggleAudioDebug: false,
  };
}
