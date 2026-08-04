import type { Vec3 } from './VehicleMath';

/**
 * Per-wheel solver output, captured once per fixed step and exposed for
 * telemetry + rendering. All vectors are in world space.
 */
export interface WheelStateData {
  /** Suspension top (anchor) in world space. */
  readonly worldAnchor: Vec3;
  /** Tyre contact point in world space. */
  readonly worldContact: Vec3;
  /** Surface normal at the contact (unit, up-facing fallback). */
  readonly worldNormal: Vec3;
  /** Suspension compression ratio: 0 (fully extended) .. 1 (fully compressed). */
  readonly compression: number;
  /** Downward normal force on the wheel (N). */
  readonly load: number;
  /** Whether the wheel is touching something this step. */
  readonly contact: boolean;
  /** Current steering angle (rad, around the up axis). */
  readonly steerAngle: number;
  /** Longitudinal traction usage, -1 (braking) .. 1 (driving). */
  readonly longitudinalSlip: number;
  /** Resulting longitudinal contact force along the wheel forward axis (N). */
  readonly longitudinalForce: number;
  /** Resulting lateral contact force along the wheel lateral axis (N). */
  readonly lateralForce: number;
  /** Velocity of the contact point along the wheel forward axis (m/s). */
  readonly forwardSpeed: number;
  /** Velocity of the contact point along the wheel lateral axis (m/s). */
  readonly lateralSpeed: number;
}

export function zeroWheelState(): WheelStateData {
  return {
    worldAnchor: { x: 0, y: 0, z: 0 },
    worldContact: { x: 0, y: 0, z: 0 },
    worldNormal: { x: 0, y: 1, z: 0 },
    compression: 0,
    load: 0,
    contact: false,
    steerAngle: 0,
    longitudinalSlip: 0,
    longitudinalForce: 0,
    lateralForce: 0,
    forwardSpeed: 0,
    lateralSpeed: 0,
  };
}
