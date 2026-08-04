import { clamp } from './VehicleMath';

/**
 * Computes the effective steer angle for a wheel, reducing it linearly as
 * forward speed approaches `reductionSpeed` (high-speed steering lock
 * would otherwise oversteer / destabilise the vehicle).
 *
 * @param steeringInput smoothed input, -1 (left) .. 1 (right).
 * @param maxSteerAngle steer angle at low speed (rad).
 * @param highSpeedSteerAngle steer angle at/above `reductionSpeed` (rad).
 * @param forwardSpeed current forward speed (m/s).
 * @param reductionSpeed speed (m/s) where reduction is fully applied.
 */
export function computeSteerAngle(
  steeringInput: number,
  maxSteerAngle: number,
  highSpeedSteerAngle: number,
  forwardSpeed: number,
  reductionSpeed: number,
): number {
  const reduction = clamp(forwardSpeed / reductionSpeed, 0, 1);
  const effective = maxSteerAngle + (highSpeedSteerAngle - maxSteerAngle) * reduction;
  return steeringInput * effective;
}
