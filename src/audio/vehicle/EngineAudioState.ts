import type { EngineAudioConfig, EngineAudioLayerConfig } from '@/config/audioConfig';
import type { VehicleInputState } from '@/input/VehicleInputState';
import type { VehicleMotionState } from '@/vehicle/VehicleMotionState';

/**
 * Provisional powertrain → audio adapter state.
 *
 * There is no transmission or real RPM source yet. This derives a plausible
 * audio RPM purely from vehicle motion + input and is explicitly documented
 * as an ESTIMATE for audio shaping, never a mechanical simulation. The
 * calculation is isolated here so it can be swapped for real transmission
 * RPM later without touching the engine audio controller.
 */
export interface EngineAudioState {
  /** RPM normalized to [0, 1] by maxRpm. */
  readonly normalizedRpm: number;
  /** Estimated RPM (finite, clamped to [idleRpm, maxRpm]). */
  readonly estimatedRpm: number;
  /** Throttle input [0, 1]. */
  readonly throttle: number;
  /** Engine load estimate [0, 1] (accel + throttle). */
  readonly load: number;
  readonly moving: boolean;
  readonly reversing: boolean;
}

export interface EngineLayerGains {
  readonly idle: number;
  readonly low: number;
  readonly mid: number;
  readonly high: number;
  readonly load: number;
}

export interface EngineLayerVolumeResult {
  readonly gains: EngineLayerGains;
  /** Sum of the per-layer weights before normalization. */
  readonly rawSum: number;
  /** Sum of the final gains (should be <= 1). */
  readonly gainSum: number;
  /** The layer id with the highest final gain. */
  readonly dominantLayer: EngineAudioLayerConfig['id'];
}

/** Identical to moveTowardExp but kept here to avoid a cross-module import. */
export function dampExp(current: number, target: number, response: number, dt: number): number {
  const safeTarget = Number.isFinite(target) ? target : current;
  const safeCurrent = Number.isFinite(current) ? current : safeTarget;
  const alpha = 1 - Math.exp(-Math.max(response, 0) * Math.min(Math.max(dt, 0), 0.1));
  return safeCurrent + (safeTarget - safeCurrent) * alpha;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(Math.max(value, 0), 1);
}

function clamp(min: number, value: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/**
 * Estimates the audio engine state from motion + input.
 *
 * - Stopped with throttle: RPM rises toward idle + `idleThrottleRpm` (revving).
 * - Moving forward: RPM scales from idle toward `maxRpmAtSpeed` by speed,
 *   plus a throttle kick, saturating at `maxRpmSpeed`.
 * - Reversing: RPM stays low (idle + throttle · reverseRpmGain).
 */
export function estimateEngineAudioState(
  motion: VehicleMotionState,
  input: Pick<VehicleInputState, 'throttle' | 'brake'>,
  config: EngineAudioConfig,
): EngineAudioState {
  const throttle = clamp01(input.throttle);
  const reversing = motion.direction === 'reverse';
  const absSpeed = Number.isFinite(motion.speedMetersPerSecond)
    ? Math.abs(motion.speedMetersPerSecond)
    : 0;
  const moving = absSpeed > 0.15 || motion.direction !== 'neutral';

  let rpm: number;
  if (reversing) {
    rpm = config.idleRpm + throttle * config.reverseRpmGain;
  } else if (!moving) {
    rpm = config.idleRpm + throttle * config.idleThrottleRpm;
  } else {
    const speedFactor = clamp(0, absSpeed / config.maxRpmSpeed, 1);
    const speedTerm = (config.maxRpmAtSpeed - config.idleRpm) * speedFactor;
    rpm = config.idleRpm + speedTerm + throttle * config.throttleRpmGain;
  }

  const estimatedRpm = clamp(config.idleRpm, rpm, config.maxRpm);
  const normalizedRpm = estimatedRpm / config.maxRpm;

  const accel = Number.isFinite(motion.longitudinalAcceleration)
    ? motion.longitudinalAcceleration
    : 0;
  const load = clamp01(throttle * 0.7 + Math.max(accel, 0) / 30);

  return { normalizedRpm, estimatedRpm, throttle, load, moving, reversing };
}

/**
 * Pure crossfade of the engine layers by normalized RPM.
 *
 * Each layer contributes a triangle window over [min, peak, max]. Weights are
 * normalized so the total never exceeds 1, guaranteeing a controlled sum and
 * click-free transitions. `dominantLayer` is derived from the final gains so
 * debug telemetry can say which layer is carrying the sound.
 */
export function computeEngineLayerGains(
  state: Pick<EngineAudioState, 'normalizedRpm' | 'load' | 'moving' | 'reversing'>,
  layers: readonly EngineAudioLayerConfig[],
): EngineLayerVolumeResult {
  const weights: Record<EngineAudioLayerConfig['id'], number> = {
    idle: 0,
    low: 0,
    mid: 0,
    high: 0,
    load: 0,
  };

  const rpm = state.normalizedRpm;
  for (const layer of layers) {
    weights[layer.id] = layerWeight(rpm, layer);
  }

  // The load layer is gated by engine load so it only sounds under strain.
  weights.load = weights.load * state.load * (state.moving || state.reversing ? 1 : 0);

  let rawSum = 0;
  for (const layer of layers) rawSum += weights[layer.id];

  const scale = rawSum > 1 ? 1 / rawSum : 1;
  const gains: EngineLayerGains = {
    idle: weights.idle * scale,
    low: weights.low * scale,
    mid: weights.mid * scale,
    high: weights.high * scale,
    load: weights.load * scale,
  };

  const gainSum = gains.idle + gains.low + gains.mid + gains.high + gains.load;
  let dominantLayer: EngineAudioLayerConfig['id'] = 'idle';
  let dominantValue = -1;
  for (const layer of layers) {
    const value = gains[layer.id];
    if (value > dominantValue) {
      dominantValue = value;
      dominantLayer = layer.id;
    }
  }

  return { gains, rawSum, gainSum, dominantLayer };
}

/**
 * Per-layer playback rate for a given layer + normalized RPM, clamped to the
 * layer's configured range. Used to raise pitch without caricature.
 */
export function layerPlaybackRate(layer: EngineAudioLayerConfig, normalizedRpm: number): number {
  const t = clamp(
    0,
    (normalizedRpm - layer.minNormalizedRpm) /
      Math.max(layer.maxNormalizedRpm - layer.minNormalizedRpm, 1e-6),
    1,
  );
  return layer.minPlaybackRate + (layer.maxPlaybackRate - layer.minPlaybackRate) * t;
}

/** Triangle window for one layer over [min, peak, max]. */
function layerWeight(rpm: number, layer: EngineAudioLayerConfig): number {
  if (rpm < layer.minNormalizedRpm || rpm > layer.maxNormalizedRpm) return 0;
  if (rpm <= layer.peakNormalizedRpm) {
    const span = layer.peakNormalizedRpm - layer.minNormalizedRpm;
    return span > 1e-6 ? (rpm - layer.minNormalizedRpm) / span : 1;
  }
  const span = layer.maxNormalizedRpm - layer.peakNormalizedRpm;
  return span > 1e-6 ? 1 - (rpm - layer.peakNormalizedRpm) / span : 1;
}
