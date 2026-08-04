/**
 * Smoothed / processed input state consumed by the vehicle simulation
 * each frame.
 */
export interface VehicleInputState {
  /** 0 = no throttle, 1 = full throttle. */
  readonly throttle: number;
  /** 0 = no brake, 1 = full brake. */
  readonly brake: number;
  /** -1 = full left, 0 = centre, 1 = full right. */
  readonly steering: number;
  /** Handbrake is held. */
  readonly handbrake: boolean;
  /** Reset has been requested this frame (consumed on read). */
  readonly resetRequested: boolean;
}

/**
 * Raw (un-smoothed) digital state from the keyboard.
 */
export interface RawVehicleInput {
  readonly forward: boolean;
  readonly backward: boolean;
  readonly left: boolean;
  readonly right: boolean;
  readonly handbrake: boolean;
  readonly reset: boolean;
}

/** Convenience constant: zeroed input. */
export const ZERO_INPUT: VehicleInputState = Object.freeze({
  throttle: 0,
  brake: 0,
  steering: 0,
  handbrake: false,
  resetRequested: false,
});
