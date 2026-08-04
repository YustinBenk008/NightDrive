import { clamp } from './VehicleMath';

export interface TireForceParams {
  readonly longitudinalGrip: number;
  readonly lateralGrip: number;
  readonly frictionMultiplier: number;
  /** Lateral slip stiffness: how quickly lateral force builds with slip. */
  readonly lateralStiffness: number;
  /** Transitions between grip and full slide (0..1). Higher = sharper. */
  readonly lateralShape?: number;
}

export interface TireForceInput {
  /** Downward normal force on the wheel (N). */
  readonly load: number;
  /** Desired longitudinal force along the wheel forward axis (N). */
  readonly longitudinalForce: number;
  /** Velocity of the contact point along the forward axis (m/s). */
  readonly forwardSpeed: number;
  /** Velocity of the contact point along the lateral axis (m/s). */
  readonly lateralVelocity: number;
}

export interface TireForceOutput {
  readonly longitudinal: number;
  readonly lateral: number;
  /** Normalised longitudinal traction usage, -1 .. 1 (telemetry). */
  readonly longitudinalSlip: number;
}

/**
 * Computes the tyre contact forces for one wheel using an anisotropic
 * friction budget (ellipse).
 *
 * Longitudinal: the desired drive/brake force, clamped to
 * `load · longitudinalGrip`. Lateral: a saturating slip model
 * `F = -maxLateral · tanh(stiffness · slipRatio)`, so grip builds linearly
 * at low slip and transitions smoothly (never abruptly) into full slide at
 * high slip. Both components are then scaled down together if the combined
 * demand exceeds the friction ellipse, so hard braking while cornering
 * trades grip between axes instead of violating the budget.
 */
export function computeTireForces(params: TireForceParams, input: TireForceInput): TireForceOutput {
  const maxLongitudinal = input.load * params.longitudinalGrip * params.frictionMultiplier;
  const maxLateral = input.load * params.lateralGrip * params.frictionMultiplier;

  const longitudinal = clamp(input.longitudinalForce, -maxLongitudinal, maxLongitudinal);

  const speed = Math.max(Math.abs(input.forwardSpeed), 0.1);
  const slipRatio = input.lateralVelocity / speed;
  const shape = params.lateralShape ?? 1;
  const lateral = -maxLateral * Math.tanh(params.lateralStiffness * shape * slipRatio);

  const longNorm = longitudinal / Math.max(maxLongitudinal, 1e-6);
  const latNorm = lateral / Math.max(maxLateral, 1e-6);
  const budget = longNorm * longNorm + latNorm * latNorm;

  if (budget > 1) {
    const scale = 1 / Math.sqrt(budget);
    return {
      longitudinal: longitudinal * scale,
      lateral: lateral * scale,
      longitudinalSlip: longNorm * scale,
    };
  }

  return {
    longitudinal,
    lateral,
    longitudinalSlip: longNorm,
  };
}
