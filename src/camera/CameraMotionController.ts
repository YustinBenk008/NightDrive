import { clampFinite, moveTowardExp } from '@/camera/CameraMath';
import type { DriverCameraConfig } from '@/config/cameraConfig';
import type { CameraAccessibilityConfig } from '@/config/cameraConfig';
import type { VehicleMotionState } from '@/vehicle/VehicleMotionState';

/**
 * Read-only snapshot of secondary driver-camera motion. Angles are in radians,
 * offsets in metres, `fov` in radians. `accelerationPitch` is positive when the
 * nose rises under acceleration and `brakingPitch` is negative when the nose
 * dives under braking; `pitchOffset` is their combined value for the composer.
 */
export interface CameraMotionState {
  readonly accelerationPitch: number;
  readonly brakingPitch: number;
  readonly roll: number;
  readonly verticalOffset: number;
  readonly longitudinalOffset: number;
  readonly pitchOffset: number;
  readonly rollOffset: number;
  readonly fov: number;
  readonly magnitude: number;
}

/** Mutable working copy; exposed read-only as `CameraMotionState`. */
interface MutableCameraMotionState {
  accelerationPitch: number;
  brakingPitch: number;
  roll: number;
  verticalOffset: number;
  longitudinalOffset: number;
  pitchOffset: number;
  rollOffset: number;
  fov: number;
  magnitude: number;
}

const DEG_TO_RAD: number = Math.PI / 180;
/** Long-frame clamp shared with CameraMath.dampingAlpha. */
const MAX_FRAME_DELTA: number = 0.1;
/** Dynamic FOV is capped at about two degrees regardless of speed. */
const MAX_FOV_DELTA_RAD: number = 2 * DEG_TO_RAD;
/** Speed that maps to a full dynamic-FOV response and full shake magnitude. */
const MAX_SPEED_MPS: number = 40;
/** Suspension compression treated as "rest" (no vertical offset). */
const VERTICAL_BASELINE: number = 0.5;
/** Vertical offset per unit of compression deviation from the rest baseline. */
const VERTICAL_GAIN: number = 0.05;
/** Hard clamp for the vertical (suspension) channel. */
const VERTICAL_MAX: number = 0.1;
/** Longitudinal (forward/backward) offset clamp. */
const LONGITUDINAL_MAX: number = 0.02;
/** Acceleration that maps to the full longitudinal offset. */
const ACCEL_REF: number = 10;
/** Multiplier applied to motion channels when reduced motion is enabled. */
const REDUCED_MOTION_SCALE: number = 0.5;

/* Tuning fallbacks mirror src/config/cameraConfig.ts defaults so a malformed
 * config degrades to finite, sensible behavior. */
const DEFAULT_MOTION_RESPONSE: number = 10;
const DEFAULT_PITCH_STRENGTH: number = 0.012;
const DEFAULT_ROLL_STRENGTH: number = 0.045;
const DEFAULT_MAX_PITCH_DEG: number = 2;
const DEFAULT_MAX_ROLL_DEG: number = 5;
const DEFAULT_FOV: number = 1.12;
const DEFAULT_SPEED_FOV_DELTA: number = 0.1;

function positiveRate(value: number, fallback: number): number {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function nonNegative(value: number, fallback: number): number {
  return Math.max(0, Number.isFinite(value) ? value : fallback);
}

/**
 * Pure secondary-motion controller for the driver camera. Consumes the vehicle
 * motion state and accessibility overrides, applies independent exponential
 * filters per channel at `config.smoothing.motion`, and produces pitch, roll,
 * and position offsets plus a dynamic FOV. No Babylon or WebGL.
 */
export class CameraMotionController {
  private readonly response: number;
  private readonly pitchStrength: number;
  private readonly rollStrength: number;
  private readonly maxPitchRad: number;
  private readonly maxRollRad: number;
  private readonly baseFov: number;
  private readonly speedFovDelta: number;

  private readonly liveState: MutableCameraMotionState = {
    accelerationPitch: 0,
    brakingPitch: 0,
    roll: 0,
    verticalOffset: 0,
    longitudinalOffset: 0,
    pitchOffset: 0,
    rollOffset: 0,
    fov: 0,
    magnitude: 0,
  };

  constructor(config: DriverCameraConfig) {
    this.response = positiveRate(config.smoothing.motion, DEFAULT_MOTION_RESPONSE);
    this.pitchStrength = nonNegative(config.motion.pitchStrength, DEFAULT_PITCH_STRENGTH);
    this.rollStrength = nonNegative(config.motion.rollStrength, DEFAULT_ROLL_STRENGTH);
    this.maxPitchRad = nonNegative(config.motion.maxPitchDeg, DEFAULT_MAX_PITCH_DEG) * DEG_TO_RAD;
    this.maxRollRad = nonNegative(config.motion.maxRollDeg, DEFAULT_MAX_ROLL_DEG) * DEG_TO_RAD;
    this.baseFov = Number.isFinite(config.fov) ? config.fov : DEFAULT_FOV;
    this.speedFovDelta = nonNegative(
      config.speedFovDelta !== undefined ? config.speedFovDelta : DEFAULT_SPEED_FOV_DELTA,
      DEFAULT_SPEED_FOV_DELTA,
    );
    this.reset();
  }

  /** Live motion state. Read-only; mutated in place by `update`. */
  get state(): CameraMotionState {
    return this.liveState;
  }

  /**
   * Advances the secondary-motion channels by `dt` seconds and returns the
   * live state. Positive longitudinal acceleration tilts the view backward and
   * nudges it backward; braking does the opposite. Channel targets are clamped
   * to the configured maxima, scaled by `motionIntensity` and reduced-motion
   * settings, and damped independently at `config.smoothing.motion`.
   */
  update(
    motionState: VehicleMotionState,
    accessibility: CameraAccessibilityConfig,
    dt: number,
  ): CameraMotionState {
    const safeDt = clampFinite(dt, 0, MAX_FRAME_DELTA, 0);
    const state = this.liveState;
    const intensity = clampFinite(accessibility.motionIntensity, 0, 1, 1);
    const reducedScale = accessibility.reducedMotion ? REDUCED_MOTION_SCALE : 1;
    const scale = intensity * reducedScale;
    const accel = Number.isFinite(motionState.longitudinalAcceleration)
      ? motionState.longitudinalAcceleration
      : 0;
    const lateral = Number.isFinite(motionState.lateralSpeed) ? motionState.lateralSpeed : 0;
    const compression = Number.isFinite(motionState.averageSuspensionCompression)
      ? motionState.averageSuspensionCompression
      : VERTICAL_BASELINE;
    const speed = Number.isFinite(motionState.speedMetersPerSecond)
      ? motionState.speedMetersPerSecond
      : 0;

    if (intensity === 0) {
      this.zeroMotionChannels();
      state.fov = this.baseFov;
      state.magnitude = 0;
      return state;
    }

    let accelTarget = 0;
    let brakeTarget = 0;
    let longTarget = 0;

    if (accel > 0) {
      accelTarget = Math.min(accel * this.pitchStrength, this.maxPitchRad) * scale;
      longTarget = -Math.min(accel / ACCEL_REF, 1) * LONGITUDINAL_MAX * scale;
    } else if (accel < 0) {
      brakeTarget = -Math.min(-accel * this.pitchStrength, this.maxPitchRad) * scale;
      longTarget = Math.min(-accel / ACCEL_REF, 1) * LONGITUDINAL_MAX * scale;
    }
    const rollTarget =
      clampFinite(lateral * this.rollStrength, -this.maxRollRad, this.maxRollRad, 0) * scale;
    const vertTarget = clampFinite(
      (VERTICAL_BASELINE - compression) * VERTICAL_GAIN * scale,
      -VERTICAL_MAX,
      VERTICAL_MAX,
      0,
    );

    state.accelerationPitch = moveTowardExp(
      state.accelerationPitch,
      accelTarget,
      this.response,
      safeDt,
    );
    state.brakingPitch = moveTowardExp(state.brakingPitch, brakeTarget, this.response, safeDt);
    state.roll = moveTowardExp(state.roll, rollTarget, this.response, safeDt);
    state.verticalOffset = moveTowardExp(state.verticalOffset, vertTarget, this.response, safeDt);
    state.longitudinalOffset = moveTowardExp(
      state.longitudinalOffset,
      longTarget,
      this.response,
      safeDt,
    );

    // Dynamic FOV: smooth toward base + a speed-scaled delta that never exceeds
    // about two degrees. Disabled entirely by reduced motion or the accessibility
    // flag; motionIntensity scales the offset proportionally.
    const fovEnabled = !accessibility.reducedMotion && accessibility.dynamicFovEnabled;
    let fovTarget = this.baseFov;
    if (fovEnabled) {
      const speedFactor = clampFinite(speed / MAX_SPEED_MPS, 0, 1, 0);
      const rawDelta = Math.min(speedFactor * this.speedFovDelta, MAX_FOV_DELTA_RAD);
      fovTarget = this.baseFov + rawDelta * intensity;
    }
    state.fov = moveTowardExp(state.fov, fovTarget, this.response, safeDt);

    state.pitchOffset = clampFinite(
      state.accelerationPitch + state.brakingPitch,
      -this.maxPitchRad,
      this.maxPitchRad,
      0,
    );
    state.rollOffset = clampFinite(state.roll, -this.maxRollRad, this.maxRollRad, 0);

    const pitchNorm =
      Math.max(Math.abs(state.accelerationPitch), Math.abs(state.brakingPitch)) / this.maxPitchRad;
    const rollNorm = Math.abs(state.roll) / this.maxRollRad;
    const verticalNorm = Math.abs(state.verticalOffset) / VERTICAL_MAX;
    const fovNorm = Math.max(0, state.fov - this.baseFov) / MAX_FOV_DELTA_RAD;
    state.magnitude = clampFinite(Math.max(pitchNorm, rollNorm, verticalNorm, fovNorm), 0, 1, 0);
    return state;
  }

  /** Zeroes every motion channel back to rest. */
  reset(): void {
    this.zeroMotionChannels();
    this.liveState.fov = this.baseFov;
    this.liveState.magnitude = 0;
  }

  private zeroMotionChannels(): void {
    this.liveState.accelerationPitch = 0;
    this.liveState.brakingPitch = 0;
    this.liveState.roll = 0;
    this.liveState.verticalOffset = 0;
    this.liveState.longitudinalOffset = 0;
    this.liveState.pitchOffset = 0;
    this.liveState.rollOffset = 0;
  }
}
