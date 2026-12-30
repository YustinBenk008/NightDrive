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

/**
 * Computes the Ackermann steer angle for an individual front wheel so the
 * inside wheel turns slightly sharper than the outside wheel, reducing scrub
 * and understeer in tight corners.
 *
 * Convention: +x is right, +z is forward, positive `centerAngle` turns right.
 */
export function computeAckermannWheelAngle(
  centerAngle: number,
  wheelAnchorX: number,
  wheelbase: number,
  trackWidth: number,
): number {
  const absAngle = Math.abs(centerAngle);
  if (absAngle < 1e-5 || wheelbase <= 0 || trackWidth <= 0 || Math.abs(wheelAnchorX) < 1e-5) {
    return centerAngle;
  }

  const turnSign = Math.sign(centerAngle);
  const turnRadius = wheelbase / Math.tan(absAngle);
  const halfTrack = trackWidth / 2;
  const isInner = Math.sign(wheelAnchorX) === turnSign;
  const wheelRadius = isInner ? Math.max(turnRadius - halfTrack, 0.25) : turnRadius + halfTrack;
  return turnSign * Math.atan(wheelbase / wheelRadius);
}
