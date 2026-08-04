/**
 * Pure math for mapping vehicle telemetry to gauge needle angles.
 * No Babylon dependency.
 *
 * Convention: 0 rad = needle at rest (zero / min position),
 * positive = clockwise rotation.
 */

/** Configuration for a linear gauge mapping. */
export interface GaugeRange {
  readonly minKph: number;
  readonly maxKph: number;
}

/**
 * Maximum angular sweep of the speedometer needle, in radians.
 * 150° = 5π/6 rad.  The needle rests at −150° and sweeps clockwise
 * to +150° at full scale (total 300° arc).
 */
const MAX_SWEEP_RAD = (5 * Math.PI) / 6;

/**
 * Maps a speed in km/h to the speedometer needle angle, in radians.
 *
 * The mapping is linear: minKph → 0 rad, maxKph → MAX_SWEEP_RAD.
 * Speeds outside the configured range are clamped.
 *
 * @param speedKilometersPerHour - Current speed (may be negative for reverse).
 * @param config - Gauge range.
 * @returns Needle angle in radians (0 = rest, positive = clockwise).
 */
export function speedometerNeedleAngle(speedKilometersPerHour: number, config: GaugeRange): number {
  const safeSpeed = Number.isFinite(speedKilometersPerHour) ? speedKilometersPerHour : 0;
  const safeMin = Number.isFinite(config.minKph) ? config.minKph : 0;
  const safeMax =
    Number.isFinite(config.maxKph) && config.maxKph > safeMin ? config.maxKph : safeMin + 1;

  const clamped = Math.min(Math.max(safeSpeed, safeMin), safeMax);
  const t = (clamped - safeMin) / (safeMax - safeMin);
  return t * MAX_SWEEP_RAD;
}
