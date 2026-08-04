import { clampFinite, moveTowardExp } from '@/camera/CameraMath';
import type { DriverCameraConfig } from '@/config/cameraConfig';

/**
 * Read-only snapshot of the head-look controller's live state. Angles are in
 * radians. `recentring` uses the brief's spelling; it is true while the view is
 * actively returning to center (manual or delayed automatic recentering).
 */
export interface HeadLookState {
  readonly currentYaw: number;
  readonly currentPitch: number;
  readonly targetYaw: number;
  readonly targetPitch: number;
  readonly recentring: boolean;
  readonly activelyLooking: boolean;
}

/** Mutable working copy; exposed read-only as `HeadLookState`. */
interface MutableHeadLookState {
  currentYaw: number;
  currentPitch: number;
  targetYaw: number;
  targetPitch: number;
  recentring: boolean;
  activelyLooking: boolean;
}

const DEG_TO_RAD: number = Math.PI / 180;
/** Radians at which a recenter counts as converged (~0.006 degrees). */
const CONVERGENCE_EPSILON: number = 1e-4;
/** Long-frame clamp shared with CameraMath.dampingAlpha. */
const MAX_FRAME_DELTA: number = 0.1;

/* Tuning fallbacks mirror the src/config/cameraConfig.ts defaults so a
 * malformed config degrades to finite, sensible behavior. */
const DEFAULT_LOOK_SMOOTHING: number = 20;
const DEFAULT_SENSITIVITY: number = 0.0022;
const DEFAULT_MANUAL_SPEED: number = 4.5;
const DEFAULT_AUTO_SPEED: number = 1.8;
const DEFAULT_AUTO_DELAY: number = 1.2;

function positiveRate(value: number, fallback: number): number {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function finiteDegrees(degrees: number): number {
  return Number.isFinite(degrees) ? Math.max(0, degrees) : 0;
}

function nonNegative(value: number, fallback: number): number {
  return Math.max(0, Number.isFinite(value) ? value : fallback);
}

/**
 * Pure head-look controller. Consumes pointer look deltas in pixels and frame
 * deltas, converts and clamps target yaw/pitch to config limits, and damps the
 * current angles toward the targets with exponential smoothing. Manual and
 * delayed automatic recentering pull targets back to zero.
 */
export class HeadLookController {
  private readonly lookSmoothing: number;
  private readonly sensitivity: number;
  private readonly manualRecenterSpeed: number;
  private readonly autoRecenterSpeed: number;
  private readonly autoRecenterDelay: number;
  private readonly yawLimitLeftRadians: number;
  private readonly yawLimitRightRadians: number;
  private readonly pitchLimitDownRadians: number;
  private readonly pitchLimitUpRadians: number;

  private pendingYaw: number = 0;
  private pendingPitch: number = 0;
  private idleTimer: number = 0;
  private manualRecentring: boolean = false;

  private readonly liveState: MutableHeadLookState = {
    currentYaw: 0,
    currentPitch: 0,
    targetYaw: 0,
    targetPitch: 0,
    recentring: false,
    activelyLooking: false,
  };

  constructor(config: DriverCameraConfig) {
    this.lookSmoothing = positiveRate(config.smoothing.look, DEFAULT_LOOK_SMOOTHING);
    this.sensitivity = Number.isFinite(config.lookSensitivity)
      ? config.lookSensitivity
      : DEFAULT_SENSITIVITY;
    this.manualRecenterSpeed = positiveRate(config.manualRecenterSpeed, DEFAULT_MANUAL_SPEED);
    this.autoRecenterSpeed = positiveRate(config.autoRecenterSpeed, DEFAULT_AUTO_SPEED);
    this.autoRecenterDelay = nonNegative(config.autoRecenterDelay, DEFAULT_AUTO_DELAY);
    this.yawLimitRightRadians = finiteDegrees(config.yawLimitRightDeg) * DEG_TO_RAD;
    this.yawLimitLeftRadians = -finiteDegrees(config.yawLimitLeftDeg) * DEG_TO_RAD;
    this.pitchLimitUpRadians = finiteDegrees(config.pitchLimitUpDeg) * DEG_TO_RAD;
    this.pitchLimitDownRadians = -finiteDegrees(config.pitchLimitDownDeg) * DEG_TO_RAD;
    this.reset();
  }

  /** Live head-look state. Read-only; mutated in place by `update`. */
  get state(): HeadLookState {
    return this.liveState;
  }

  /**
   * Accumulates a pointer look delta in pixels. Mouse X changes yaw and mouse Y
   * changes pitch (positive dy = pointer down = look down). Non-finite deltas
   * are discarded. Sensitivity converts pixels to radians on input.
   */
  addLookDelta(dx: number, dy: number): void {
    const safeDx = Number.isFinite(dx) ? dx : 0;
    const safeDy = Number.isFinite(dy) ? dy : 0;
    this.pendingYaw += safeDx * this.sensitivity;
    this.pendingPitch += -safeDy * this.sensitivity;
  }

  /**
   * Commands a smooth manual recenter: targets snap to zero and current angles
   * damp at `manualRecenterSpeed` until they converge with the targets. Any
   * un-applied look deltas are dropped so the recenter is deterministic.
   */
  requestRecenter(): void {
    this.manualRecentring = true;
    this.idleTimer = 0;
    this.pendingYaw = 0;
    this.pendingPitch = 0;
    this.liveState.targetYaw = 0;
    this.liveState.targetPitch = 0;
  }

  /**
   * Advances the controller by `dt` seconds and returns the updated state.
   * Applies accumulated deltas to clamped targets, tracks the idle timer for
   * delayed auto-recenter, and damps current angles toward their targets.
   */
  update(dt: number): HeadLookState {
    const safeDt = clampFinite(dt, 0, MAX_FRAME_DELTA, 0);
    const state = this.liveState;
    const hasLookInput = this.pendingYaw !== 0 || this.pendingPitch !== 0;

    if (hasLookInput) {
      this.idleTimer = 0;
      state.targetYaw = clampFinite(
        state.targetYaw + this.pendingYaw,
        this.yawLimitLeftRadians,
        this.yawLimitRightRadians,
        state.targetYaw,
      );
      state.targetPitch = clampFinite(
        state.targetPitch + this.pendingPitch,
        this.pitchLimitDownRadians,
        this.pitchLimitUpRadians,
        state.targetPitch,
      );
    } else {
      this.idleTimer += safeDt;
      if (this.idleTimer >= this.autoRecenterDelay) {
        state.targetYaw = moveTowardExp(state.targetYaw, 0, this.autoRecenterSpeed, safeDt);
        state.targetPitch = moveTowardExp(state.targetPitch, 0, this.autoRecenterSpeed, safeDt);
      }
    }

    this.pendingYaw = 0;
    this.pendingPitch = 0;
    state.activelyLooking = hasLookInput;

    if (this.isConverged(state)) {
      this.manualRecentring = false;
    }

    const lookResponse = this.manualRecentring ? this.manualRecenterSpeed : this.lookSmoothing;
    state.currentYaw = moveTowardExp(state.currentYaw, state.targetYaw, lookResponse, safeDt);
    state.currentPitch = moveTowardExp(state.currentPitch, state.targetPitch, lookResponse, safeDt);

    state.recentring =
      this.manualRecentring ||
      (this.idleTimer >= this.autoRecenterDelay && !hasLookInput && !this.isCentered(state));

    return state;
  }

  /** Drops any accumulated but not-yet-applied look deltas. */
  clearDeltas(): void {
    this.pendingYaw = 0;
    this.pendingPitch = 0;
  }

  /** Zeroes all state: angles, pending deltas, idle timer, and recenter state. */
  reset(): void {
    this.pendingYaw = 0;
    this.pendingPitch = 0;
    this.idleTimer = 0;
    this.manualRecentring = false;
    this.liveState.currentYaw = 0;
    this.liveState.currentPitch = 0;
    this.liveState.targetYaw = 0;
    this.liveState.targetPitch = 0;
    this.liveState.recentring = false;
    this.liveState.activelyLooking = false;
  }

  private isConverged(state: MutableHeadLookState): boolean {
    return (
      Math.abs(state.currentYaw - state.targetYaw) < CONVERGENCE_EPSILON &&
      Math.abs(state.currentPitch - state.targetPitch) < CONVERGENCE_EPSILON
    );
  }

  private isCentered(state: MutableHeadLookState): boolean {
    return (
      Math.abs(state.targetYaw) < CONVERGENCE_EPSILON &&
      Math.abs(state.targetPitch) < CONVERGENCE_EPSILON &&
      Math.abs(state.currentYaw) < CONVERGENCE_EPSILON &&
      Math.abs(state.currentPitch) < CONVERGENCE_EPSILON
    );
  }
}
