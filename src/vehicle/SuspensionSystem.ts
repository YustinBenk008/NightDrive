export interface SuspensionParams {
  readonly springStrength: number;
  readonly dampingCompression: number;
  readonly dampingRelaxation: number;
}

/**
 * Computes the upward suspension force for one wheel from the spring
 * compression ratio and its compression velocity.
 *
 *   F = k · (compression · travel) + c · v_compression
 *
 * Damping uses `dampingCompression` while the spring is being compressed
 * and `dampingRelaxation` while it extends, so bumps feel firm while the
 * body settles back smoothly.
 *
 * @param compression 0 (extended) .. 1 (fully compressed).
 * @param compressionVelocity positive while compressing (m/s).
 * @param maxTravel spring travel in metres.
 * @returns positive upward force (N). May be negative if the wheel is
 * extending very fast; callers clamp to ≥ 0 before applying.
 */
export function computeSuspensionForce(
  params: SuspensionParams,
  compression: number,
  compressionVelocity: number,
  maxTravel: number,
): number {
  const springForce = params.springStrength * compression * maxTravel;
  const dampingCoeff =
    compressionVelocity >= 0 ? params.dampingCompression : params.dampingRelaxation;
  const dampingForce = dampingCoeff * compressionVelocity;
  return springForce + dampingForce;
}
