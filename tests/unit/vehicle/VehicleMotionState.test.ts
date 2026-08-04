import { describe, expect, it } from 'vitest';
import { zeroVehicleMotionState } from '@/vehicle/VehicleMotionState';

describe('VehicleMotionState', () => {
  it('starts at a stationary neutral state', () => {
    expect(zeroVehicleMotionState()).toEqual({
      speedMetersPerSecond: 0,
      speedKilometersPerHour: 0,
      forwardSpeed: 0,
      lateralSpeed: 0,
      longitudinalAcceleration: 0,
      steeringAngle: 0,
      averageSuspensionCompression: 0,
      groundedWheelCount: 0,
      handbrake: false,
      direction: 'neutral',
    });
  });
});
