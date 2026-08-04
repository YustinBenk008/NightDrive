export type VehicleDirection = 'forward' | 'reverse' | 'neutral';

export interface VehicleMotionState {
  readonly speedMetersPerSecond: number;
  readonly speedKilometersPerHour: number;
  readonly forwardSpeed: number;
  readonly lateralSpeed: number;
  readonly longitudinalAcceleration: number;
  readonly steeringAngle: number;
  readonly averageSuspensionCompression: number;
  readonly groundedWheelCount: number;
  readonly handbrake: boolean;
  readonly direction: VehicleDirection;
}

export function zeroVehicleMotionState(): VehicleMotionState {
  return {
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
  };
}
