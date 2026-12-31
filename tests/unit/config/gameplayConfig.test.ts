import { describe, it, expect } from 'vitest';
import { defaultGameplayConfig, validateGameplayConfig } from '@/config/gameplayConfig';

describe('gameplayConfig', () => {
  it('validates defaultGameplayConfig without error', () => {
    expect(() => validateGameplayConfig(defaultGameplayConfig)).not.toThrow();
    expect(defaultGameplayConfig.initialTimerSeconds).toBeGreaterThan(0);
    expect(defaultGameplayConfig.maxTimerSeconds).toBeGreaterThanOrEqual(
      defaultGameplayConfig.initialTimerSeconds,
    );
    expect(defaultGameplayConfig.maxDeliveryDistanceMeters).toBeGreaterThanOrEqual(
      defaultGameplayConfig.minDeliveryDistanceMeters,
    );
  });

  it('rejects non-positive initialTimerSeconds', () => {
    expect(() =>
      validateGameplayConfig({ ...defaultGameplayConfig, initialTimerSeconds: 0 }),
    ).toThrow(/initialTimerSeconds/);
  });

  it('rejects maxTimerSeconds smaller than initialTimerSeconds', () => {
    expect(() =>
      validateGameplayConfig({
        ...defaultGameplayConfig,
        initialTimerSeconds: 90,
        maxTimerSeconds: 60,
      }),
    ).toThrow(/maxTimerSeconds/);
  });

  it('rejects negative deliveryBonusSeconds or scores', () => {
    expect(() =>
      validateGameplayConfig({ ...defaultGameplayConfig, deliveryBonusSeconds: -1 }),
    ).toThrow(/deliveryBonusSeconds/);
    expect(() =>
      validateGameplayConfig({ ...defaultGameplayConfig, distanceScorePerMeter: -0.5 }),
    ).toThrow(/distanceScorePerMeter/);
    expect(() =>
      validateGameplayConfig({ ...defaultGameplayConfig, deliveryBaseScore: -10 }),
    ).toThrow(/deliveryBaseScore/);
    expect(() =>
      validateGameplayConfig({ ...defaultGameplayConfig, timeBonusPerSecond: -1 }),
    ).toThrow(/timeBonusPerSecond/);
  });

  it('rejects invalid distance bounds, checkpoint radius, trigger speed, and rollover grace', () => {
    expect(() =>
      validateGameplayConfig({ ...defaultGameplayConfig, checkpointRadiusMeters: 0 }),
    ).toThrow(/checkpointRadiusMeters/);
    expect(() =>
      validateGameplayConfig({
        ...defaultGameplayConfig,
        minDeliveryDistanceMeters: 300,
        maxDeliveryDistanceMeters: 200,
      }),
    ).toThrow(/delivery distance bounds/);
    expect(() =>
      validateGameplayConfig({ ...defaultGameplayConfig, startTriggerSpeedMps: 0 }),
    ).toThrow(/startTriggerSpeedMps/);
    expect(() =>
      validateGameplayConfig({ ...defaultGameplayConfig, upsideDownGraceSeconds: 0 }),
    ).toThrow(/upsideDownGraceSeconds/);
  });
});
