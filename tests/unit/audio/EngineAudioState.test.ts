import { describe, expect, it } from 'vitest';
import {
  computeEngineLayerGains,
  dampExp,
  estimateEngineAudioState,
  layerPlaybackRate,
} from '@/audio/vehicle/EngineAudioState';
import { defaultAudioConfig } from '@/config/audioConfig';
import type { VehicleMotionState } from '@/vehicle/VehicleMotionState';
import { zeroVehicleMotionState } from '@/vehicle/VehicleMotionState';

function motion(overrides: Partial<VehicleMotionState>): VehicleMotionState {
  return { ...zeroVehicleMotionState(), ...overrides };
}

describe('estimateEngineAudioState', () => {
  const config = defaultAudioConfig.engine;

  it('revs toward idle throttle RPM while stopped', () => {
    const state = estimateEngineAudioState(motion({}), { throttle: 1, brake: 0 }, config);
    expect(state.estimatedRpm).toBeCloseTo(config.idleRpm + config.idleThrottleRpm, 1);
    expect(state.moving).toBe(false);
    expect(state.normalizedRpm).toBeCloseTo(state.estimatedRpm / config.maxRpm, 5);
  });

  it('scales RPM with speed and adds throttle kick when moving', () => {
    const state = estimateEngineAudioState(
      motion({ speedMetersPerSecond: 20, direction: 'forward' }),
      { throttle: 0.5, brake: 0 },
      config,
    );
    expect(state.moving).toBe(true);
    const speedTerm = ((config.maxRpmAtSpeed - config.idleRpm) * 20) / config.maxRpmSpeed;
    expect(state.estimatedRpm).toBeCloseTo(
      config.idleRpm + speedTerm + 0.5 * config.throttleRpmGain,
      1,
    );
    expect(state.load).toBeGreaterThan(0);
  });

  it('clamps RPM to the engine ceiling', () => {
    const state = estimateEngineAudioState(
      motion({ speedMetersPerSecond: 200, direction: 'forward' }),
      { throttle: 1, brake: 0 },
      config,
    );
    expect(state.estimatedRpm).toBe(config.maxRpm);
    expect(state.normalizedRpm).toBe(1);
  });

  it('keeps reverse RPM low regardless of speed', () => {
    const state = estimateEngineAudioState(
      motion({ speedMetersPerSecond: 30, direction: 'reverse' }),
      { throttle: 1, brake: 0 },
      config,
    );
    expect(state.reversing).toBe(true);
    expect(state.estimatedRpm).toBeCloseTo(config.idleRpm + config.reverseRpmGain, 1);
  });

  it('handles non-finite input without NaN propagation', () => {
    const state = estimateEngineAudioState(
      motion({ speedMetersPerSecond: Number.NaN, longitudinalAcceleration: Number.NaN }),
      { throttle: Number.NaN, brake: Number.NaN },
      config,
    );
    expect(state.estimatedRpm).toBeGreaterThan(0);
    expect(state.normalizedRpm).toBeGreaterThan(0);
    expect(Number.isFinite(state.load)).toBe(true);
  });
});

describe('computeEngineLayerGains', () => {
  const layers = defaultAudioConfig.engine.layers;

  it('never exceeds a total gain of 1', () => {
    for (const rpm of [0, 0.25, 0.5, 0.75, 1]) {
      const result = computeEngineLayerGains(
        { normalizedRpm: rpm, load: 1, moving: true, reversing: false },
        layers,
      );
      expect(result.gainSum).toBeLessThanOrEqual(1.0001);
    }
  });

  it('idle layer dominates at rest', () => {
    const result = computeEngineLayerGains(
      { normalizedRpm: 0, load: 0, moving: false, reversing: false },
      layers,
    );
    expect(result.dominantLayer).toBe('idle');
  });

  it('high layer dominates in the upper RPM band', () => {
    const result = computeEngineLayerGains(
      { normalizedRpm: 0.8, load: 1, moving: true, reversing: false },
      layers,
    );
    expect(result.dominantLayer).toBe('high');
  });

  it('load layer is gated by load and motion', () => {
    const stopped = computeEngineLayerGains(
      { normalizedRpm: 0.7, load: 1, moving: false, reversing: false },
      layers,
    );
    expect(stopped.gains.load).toBe(0);

    const moving = computeEngineLayerGains(
      { normalizedRpm: 0.7, load: 1, moving: true, reversing: false },
      layers,
    );
    expect(moving.gains.load).toBeGreaterThan(0);
  });
});

describe('layerPlaybackRate', () => {
  it('returns the min rate at the layer floor and max at its ceiling', () => {
    const layer = defaultAudioConfig.engine.layers[2]!;
    expect(layerPlaybackRate(layer, layer.minNormalizedRpm)).toBeCloseTo(layer.minPlaybackRate, 5);
    expect(layerPlaybackRate(layer, layer.maxNormalizedRpm)).toBeCloseTo(layer.maxPlaybackRate, 5);
  });

  it('clamps outside the window', () => {
    const layer = defaultAudioConfig.engine.layers[0]!;
    expect(layerPlaybackRate(layer, 0)).toBeCloseTo(layer.minPlaybackRate, 5);
    expect(layerPlaybackRate(layer, 1)).toBeCloseTo(layer.maxPlaybackRate, 5);
  });
});

describe('dampExp', () => {
  it('moves toward the target without overshoot', () => {
    expect(dampExp(0, 1, 10, 0.001)).toBeGreaterThan(0);
    expect(dampExp(0, 1, 10, 0.001)).toBeLessThan(1);
    expect(dampExp(1, 1, 10, 0.1)).toBeCloseTo(1, 5);
  });

  it('survives non-finite inputs', () => {
    expect(dampExp(Number.NaN, 0.5, 10, 0.1)).toBe(0.5);
    expect(dampExp(0.5, Number.NaN, 10, 0.1)).toBe(0.5);
  });
});
