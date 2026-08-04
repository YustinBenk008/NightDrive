/**
 * Pure math for mapping the vehicle's processed steering angle to the
 * visual steering-wheel rotation.  No Babylon dependency.
 *
 * The vehicle-physics layer emits a steering angle in degrees; the
 * visual wheel has its own ratio (turns of the wheel per degree of
 * road-wheel deflection) and a maximum rotation that prevents the
 * mesh from spinning past a realistic stop.
 */

/**
 * Maps the processed (damped) vehicle steering angle to the visual
 * steering-wheel target rotation, in degrees.
 *
 * @param processedSteeringAngle - Vehicle steering angle in degrees (positive = right).
 * @param ratio - Steering ratio (visual degrees per vehicle degree).
 * @param maxAngle - Maximum visual rotation, clamped symmetrically.
 * @returns Clamped target rotation in degrees.
 */
export function computeSteeringWheelTarget(
  processedSteeringAngle: number,
  ratio: number,
  maxAngle: number,
): number {
  if (!Number.isFinite(processedSteeringAngle)) return 0;

  const safeRatio = Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
  const safeMax = Number.isFinite(maxAngle) && maxAngle > 0 ? maxAngle : 0;

  const raw = processedSteeringAngle * safeRatio;
  return Math.min(Math.max(raw, -safeMax), safeMax);
}
