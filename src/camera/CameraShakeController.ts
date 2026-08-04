import { clampFinite, moveTowardExp } from '@/camera/CameraMath';
import type { DriverCameraConfig } from '@/config/cameraConfig';
import type { CameraAccessibilityConfig } from '@/config/cameraConfig';
import type { VehicleMotionState } from '@/vehicle/VehicleMotionState';

/**
 * Read-only snapshot of deterministic camera vibration. Position offsets are in
 * metres, rotation offsets in radians (pitch, yaw, roll around x, y, z). All
 * six axes are driven by fixed sine frequencies and phases derived from the
 * config seed; `magnitude` is the shared 0..1 envelope.
 */
export interface CameraShakeState {
  readonly position: {
    readonly x: number;
    readonly y: number;
    readonly z: number;
  };
  readonly rotation: {
    readonly x: number;
    readonly y: number;
    readonly z: number;
  };
  readonly magnitude: number;
}

/** Mutable working copy; exposed read-only as `CameraShakeState`. */
interface MutableCameraShakeState {
  position: { x: number; y: number; z: number };
  rotation: { x: number; y: number; z: number };
  magnitude: number;
}

const DEG_TO_RAD: number = Math.PI / 180;
const TWO_PI: number = 2 * Math.PI;
/** Long-frame clamp shared with CameraMath.dampingAlpha. */
const MAX_FRAME_DELTA: number = 0.1;
/** Speed that maps to a full shake magnitude. */
const MAX_SPEED_MPS: number = 40;
/** Suspension compression treated as "rest" (no extra shake from bumps). */
const SUSPENSION_BASELINE: number = 0.5;
/** Road-noise floor plus compression-deviation gain for the shake envelope. */
const SUSPENSION_FLOOR: number = 0.3;
const SUSPENSION_DEVIATION_GAIN: number = 1.6;
/** Number of vibration axes: position x/y/z then rotation x/y/z. */
const AXIS_COUNT: number = 6;
/** Spread of derived frequencies around the base frequency. */
const FREQUENCY_SPREAD: number = 0.25;

/* Tuning fallbacks mirror src/config/cameraConfig.ts defaults so a malformed
 * config degrades to finite, sensible behavior. */
const DEFAULT_FREQUENCY_HZ: number = 13;
const DEFAULT_POSITION_AMPLITUDE: number = 0.006;
const DEFAULT_ROTATION_AMPLITUDE_DEG: number = 0.14;
const DEFAULT_SEED: number = 271828;
const DEFAULT_SHAKE_RESPONSE: number = 24;

/** Deterministic [0, 1) hash from a seed; never uses Math.random(). */
function fractHash(input: number): number {
  const value = Math.sin(input) * 43758.5453;
  return value - Math.floor(value);
}

function positiveRate(value: number, fallback: number): number {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function nonNegative(value: number, fallback: number): number {
  return Math.max(0, Number.isFinite(value) ? value : fallback);
}

/**
 * Deterministic camera-vibration controller. Sine phases and per-axis frequency
 * multipliers are fixed at construction from `config.vibration.seed`, so equal
 * elapsed time and state always produce equal shake. The shared magnitude
 * envelope scales with speed and suspension compression, damps at
 * `config.smoothing.shake`, and drops to zero with no grounded wheels, disabled
 * vibration, or zero motion intensity. No Babylon or WebGL.
 */
export class CameraShakeController {
  private readonly frequencyHz: number;
  private readonly positionAmplitude: number;
  private readonly rotationAmplitudeRad: number;
  private readonly response: number;
  private readonly phases: Float64Array;
  private readonly frequencyMultipliers: Float64Array;

  private readonly liveState: MutableCameraShakeState = {
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    magnitude: 0,
  };

  constructor(config: DriverCameraConfig) {
    this.frequencyHz = positiveRate(config.vibration.frequencyHz, DEFAULT_FREQUENCY_HZ);
    this.positionAmplitude = nonNegative(
      config.vibration.positionAmplitude,
      DEFAULT_POSITION_AMPLITUDE,
    );
    this.rotationAmplitudeRad =
      nonNegative(config.vibration.rotationAmplitudeDeg, DEFAULT_ROTATION_AMPLITUDE_DEG) *
      DEG_TO_RAD;
    this.response = positiveRate(config.smoothing.shake, DEFAULT_SHAKE_RESPONSE);
    const seed = Number.isFinite(config.vibration.seed) ? config.vibration.seed : DEFAULT_SEED;
    this.phases = new Float64Array(AXIS_COUNT);
    this.frequencyMultipliers = new Float64Array(AXIS_COUNT);
    for (let axis = 0; axis < AXIS_COUNT; axis += 1) {
      this.phases[axis] = fractHash(seed * (axis + 1) * 12.9898) * TWO_PI;
      this.frequencyMultipliers[axis] =
        1 + FREQUENCY_SPREAD * fractHash(seed * (axis + 7) * 78.233);
    }
  }

  /** Live shake state. Read-only; mutated in place by `update`. */
  get state(): CameraShakeState {
    return this.liveState;
  }

  /**
   * Advances the vibration by `dt` seconds at absolute `elapsed` time and
   * returns the live state. Outputs are `amplitude * magnitude * sin(...)` per
   * axis, so the same controller, state, and elapsed time always reproduce the
   * same shake.
   */
  update(
    motionState: VehicleMotionState,
    accessibility: CameraAccessibilityConfig,
    elapsed: number,
    dt: number,
  ): CameraShakeState {
    const safeDt = clampFinite(dt, 0, MAX_FRAME_DELTA, 0);
    const safeElapsed = Number.isFinite(elapsed) ? Math.max(0, elapsed) : 0;
    const state = this.liveState;
    const intensity = clampFinite(accessibility.motionIntensity, 0, 1, 1);
    const enabled =
      accessibility.vibrationEnabled && motionState.groundedWheelCount > 0 && intensity > 0;

    let magnitudeTarget = 0;
    if (enabled) {
      const speed = Number.isFinite(motionState.speedMetersPerSecond)
        ? Math.max(0, motionState.speedMetersPerSecond)
        : 0;
      const compression = Number.isFinite(motionState.averageSuspensionCompression)
        ? clampFinite(motionState.averageSuspensionCompression, 0, 1, SUSPENSION_BASELINE)
        : SUSPENSION_BASELINE;
      const speedFactor = clampFinite(speed / MAX_SPEED_MPS, 0, 1, 0);
      const suspensionFactor =
        SUSPENSION_FLOOR + SUSPENSION_DEVIATION_GAIN * Math.abs(compression - SUSPENSION_BASELINE);
      magnitudeTarget = clampFinite(speedFactor * suspensionFactor * intensity, 0, 1, 0);
    }
    state.magnitude = moveTowardExp(state.magnitude, magnitudeTarget, this.response, safeDt);

    if (state.magnitude === 0) {
      this.zeroChannels();
      return state;
    }

    const magnitude = state.magnitude;
    const position = state.position;
    const rotation = state.rotation;
    const baseAngle = TWO_PI * this.frequencyHz * safeElapsed;

    position.x = clampFinite(
      this.positionAmplitude *
        magnitude *
        Math.sin(baseAngle * this.frequencyMultipliers[0]! + this.phases[0]!),
      -this.positionAmplitude,
      this.positionAmplitude,
      0,
    );
    position.y = clampFinite(
      this.positionAmplitude *
        magnitude *
        Math.sin(baseAngle * this.frequencyMultipliers[1]! + this.phases[1]!),
      -this.positionAmplitude,
      this.positionAmplitude,
      0,
    );
    position.z = clampFinite(
      this.positionAmplitude *
        magnitude *
        Math.sin(baseAngle * this.frequencyMultipliers[2]! + this.phases[2]!),
      -this.positionAmplitude,
      this.positionAmplitude,
      0,
    );

    rotation.x = clampFinite(
      this.rotationAmplitudeRad *
        magnitude *
        Math.sin(baseAngle * this.frequencyMultipliers[3]! + this.phases[3]!),
      -this.rotationAmplitudeRad,
      this.rotationAmplitudeRad,
      0,
    );
    rotation.y = clampFinite(
      this.rotationAmplitudeRad *
        magnitude *
        Math.sin(baseAngle * this.frequencyMultipliers[4]! + this.phases[4]!),
      -this.rotationAmplitudeRad,
      this.rotationAmplitudeRad,
      0,
    );
    rotation.z = clampFinite(
      this.rotationAmplitudeRad *
        magnitude *
        Math.sin(baseAngle * this.frequencyMultipliers[5]! + this.phases[5]!),
      -this.rotationAmplitudeRad,
      this.rotationAmplitudeRad,
      0,
    );
    return state;
  }

  /** Zeroes the magnitude and every output channel back to rest. */
  reset(): void {
    this.liveState.magnitude = 0;
    this.zeroChannels();
  }

  private zeroChannels(): void {
    this.liveState.position.x = 0;
    this.liveState.position.y = 0;
    this.liveState.position.z = 0;
    this.liveState.rotation.x = 0;
    this.liveState.rotation.y = 0;
    this.liveState.rotation.z = 0;
  }
}
