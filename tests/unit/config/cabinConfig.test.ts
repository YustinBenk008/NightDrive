import { describe, expect, it } from 'vitest';
import { defaultCabinConfig, validateCabinConfig } from '@/config/cabinConfig';

describe('cabinConfig', () => {
  it('provides a valid serializable cabin palette and every required local anchor', () => {
    expect(() => validateCabinConfig(defaultCabinConfig)).not.toThrow();
    expect(defaultCabinConfig.palette.charcoal).toEqual({ r: 0.055, g: 0.055, b: 0.06 });
    expect(defaultCabinConfig.palette.amber).toEqual({ r: 1, g: 0.43, b: 0.08 });
    expect(Object.keys(defaultCabinConfig.anchors).sort()).toEqual([
      'centerMirror',
      'digitalClock',
      'dogFigurine',
      'driverCamera',
      'gearLever',
      'handbrake',
      'leftMirror',
      'map',
      'note',
      'passengerSeat',
      'radio',
      'rearSeats',
      'rightMirror',
      'speedometer',
      'steeringWheel',
      'tachometer',
    ]);
    expect(defaultCabinConfig.steering.ratio).toBeGreaterThan(0);
    expect(defaultCabinConfig.speedometer.maxKph).toBeGreaterThan(0);
    expect(defaultCabinConfig.tachometer.maxRpm).toBeGreaterThan(0);
  });

  it('fails fast for non-finite anchors and invalid gauge ranges', () => {
    expect(() =>
      validateCabinConfig({
        ...defaultCabinConfig,
        speedometer: { minKph: 220, maxKph: 220 },
      }),
    ).toThrow();
    expect(() =>
      validateCabinConfig({
        ...defaultCabinConfig,
        anchors: {
          ...defaultCabinConfig.anchors,
          radio: {
            ...defaultCabinConfig.anchors.radio,
            position: { ...defaultCabinConfig.anchors.radio.position, x: Number.POSITIVE_INFINITY },
          },
        },
      }),
    ).toThrow();
  });
});
