import type { VehicleMotionState } from '@/vehicle/VehicleMotionState';

/**
 * Provides an estimated engine RPM for the cabin tachometer display.
 *
 * The interface is intentionally replaceable so a future powertrain
 * source (real physics, engine model, or CAN-bus data) can slot in
 * without touching the instrument cluster visual.
 *
 * The current default implementation produces a plausible ICE-style
 * idle-and-cruise curve purely from vehicle speed and throttle input.
 */
export interface EstimatedEngineSpeedSource {
  /**
   * Returns an estimated RPM value for the tachometer.
   *
   * @param motion   - Current vehicle motion state (speed, direction, etc.).
   * @param throttle - Throttle input in [0, 1].
   * @returns Estimated RPM (finite, clamped to tachometer range).
   */
  getEstimatedRpm(motion: VehicleMotionState, throttle: number): number;
}

/** Configuration for the default estimated RPM source. */
export interface EstimatedEngineSpeedConfig {
  readonly minRpm: number;
  readonly maxRpm: number;
  /** Idle RPM when stopped with no throttle. */
  readonly idleRpm: number;
  /** Maximum RPM at full throttle and high speed. */
  readonly maxRpmAtFullThrottle: number;
}

const DEFAULT_CONFIG: EstimatedEngineSpeedConfig = {
  minRpm: 0,
  maxRpm: 7000,
  idleRpm: 800,
  maxRpmAtFullThrottle: 6500,
};

/**
 * Default estimated engine speed source.
 *
 * Produces a plausible RPM curve:
 * - Idle floor (~800 RPM) when stationary with no throttle.
 * - Scales with speed and throttle; higher throttle and speed → higher RPM.
 * - Reverse gear: RPM stays low (near idle).
 * - Output is always clamped to the configured tachometer range.
 *
 * Named "estimated" because this is NOT a physics simulation — it's a
 * visual approximation for the dashboard tachometer.
 */
export class DefaultEstimatedEngineSpeed implements EstimatedEngineSpeedSource {
  private readonly cfg: EstimatedEngineSpeedConfig;

  constructor(config?: Partial<EstimatedEngineSpeedConfig>) {
    this.cfg = { ...DEFAULT_CONFIG, ...config };
  }

  getEstimatedRpm(motion: VehicleMotionState, throttle: number): number {
    const safeThrottle = Number.isFinite(throttle) ? Math.min(Math.max(throttle, 0), 1) : 0;
    const safeSpeed = Number.isFinite(motion.speedKilometersPerHour)
      ? Math.abs(motion.speedKilometersPerHour)
      : 0;

    // Reverse: keep RPM low, near idle.
    if (motion.direction === 'reverse') {
      const reverseRpm = this.cfg.idleRpm + safeThrottle * 400;
      return clampRpm(reverseRpm, this.cfg.minRpm, this.cfg.maxRpm);
    }

    // Forward / neutral: blend idle → max based on speed and throttle.
    const speedFactor = Math.min(safeSpeed / 200, 1); // normalise to 0..1 at 200 kph
    const baseRpm =
      this.cfg.idleRpm + (this.cfg.maxRpmAtFullThrottle - this.cfg.idleRpm) * speedFactor;
    const throttleBoost = safeThrottle * (this.cfg.maxRpmAtFullThrottle - this.cfg.idleRpm) * 0.3;
    const rpm = baseRpm + throttleBoost;

    return clampRpm(rpm, this.cfg.minRpm, this.cfg.maxRpm);
  }
}

function clampRpm(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(Math.max(value, min), max);
}
