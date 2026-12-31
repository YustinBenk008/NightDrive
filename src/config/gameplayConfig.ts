/**
 * Central tuning parameters for Phase 7 gameplay loop (deliveries, countdown
 * timer, distance scoring, and rollover/time-out game-over rules).
 */
export interface GameplayConfig {
  /** Starting countdown timer in seconds once the player begins driving. */
  readonly initialTimerSeconds: number;
  /** Extra time awarded upon reaching each delivery checkpoint. */
  readonly deliveryBonusSeconds: number;
  /** Upper bound on the countdown timer. */
  readonly maxTimerSeconds: number;
  /** Horizontal trigger radius (m) to complete a delivery checkpoint. */
  readonly checkpointRadiusMeters: number;
  /** Preferred minimum distance (m) to the next delivery waypoint. */
  readonly minDeliveryDistanceMeters: number;
  /** Preferred maximum distance (m) to the next delivery waypoint. */
  readonly maxDeliveryDistanceMeters: number;
  /** Points earned per meter driven while active. */
  readonly distanceScorePerMeter: number;
  /** Base points awarded on each completed delivery. */
  readonly deliveryBaseScore: number;
  /** Additional points per remaining second when a delivery completes. */
  readonly timeBonusPerSecond: number;
  /** Speed (m/s) above which the run transitions from `ready` to `active`. */
  readonly startTriggerSpeedMps: number;
  /** Seconds the car may remain upside-down before triggering game over. */
  readonly upsideDownGraceSeconds: number;
}

export const defaultGameplayConfig: GameplayConfig = {
  initialTimerSeconds: 90,
  deliveryBonusSeconds: 35,
  maxTimerSeconds: 180,
  checkpointRadiusMeters: 14,
  minDeliveryDistanceMeters: 140,
  maxDeliveryDistanceMeters: 420,
  distanceScorePerMeter: 1,
  deliveryBaseScore: 500,
  timeBonusPerSecond: 10,
  startTriggerSpeedMps: 1.0,
  upsideDownGraceSeconds: 4.0,
};

export function validateGameplayConfig(config: GameplayConfig): void {
  if (!Number.isFinite(config.initialTimerSeconds) || config.initialTimerSeconds <= 0) {
    throw new Error('initialTimerSeconds must be positive');
  }
  if (!Number.isFinite(config.deliveryBonusSeconds) || config.deliveryBonusSeconds < 0) {
    throw new Error('deliveryBonusSeconds must be non-negative');
  }
  if (
    !Number.isFinite(config.maxTimerSeconds) ||
    config.maxTimerSeconds < config.initialTimerSeconds
  ) {
    throw new Error('maxTimerSeconds must be >= initialTimerSeconds');
  }
  if (!Number.isFinite(config.checkpointRadiusMeters) || config.checkpointRadiusMeters <= 0) {
    throw new Error('checkpointRadiusMeters must be positive');
  }
  if (
    !Number.isFinite(config.minDeliveryDistanceMeters) ||
    !Number.isFinite(config.maxDeliveryDistanceMeters) ||
    config.minDeliveryDistanceMeters <= 0 ||
    config.maxDeliveryDistanceMeters < config.minDeliveryDistanceMeters
  ) {
    throw new Error('delivery distance bounds must be positive and ordered');
  }
  if (!Number.isFinite(config.distanceScorePerMeter) || config.distanceScorePerMeter < 0) {
    throw new Error('distanceScorePerMeter must be non-negative');
  }
  if (!Number.isFinite(config.deliveryBaseScore) || config.deliveryBaseScore < 0) {
    throw new Error('deliveryBaseScore must be non-negative');
  }
  if (!Number.isFinite(config.timeBonusPerSecond) || config.timeBonusPerSecond < 0) {
    throw new Error('timeBonusPerSecond must be non-negative');
  }
  if (!Number.isFinite(config.startTriggerSpeedMps) || config.startTriggerSpeedMps <= 0) {
    throw new Error('startTriggerSpeedMps must be positive');
  }
  if (!Number.isFinite(config.upsideDownGraceSeconds) || config.upsideDownGraceSeconds <= 0) {
    throw new Error('upsideDownGraceSeconds must be positive');
  }
}
