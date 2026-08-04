/**
 * Identifiers for the four suspension corners.
 */
export type WheelId = 'front-left' | 'front-right' | 'rear-left' | 'rear-right';

/**
 * A point in chassis-local space (unrotated body frame):
 *   +x → right, +y → up, +z → forward.
 */
export interface WheelAnchor {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * Per-corner suspension + tyre configuration.
 *
 * The suspension spring supports `weightOnWheel` (≈ m·g / 4) plus the
 * reactive force from tyre loads. `springStrength` and the damping values
 * are tuned for the chassis mass; damping is split between compression
 * and relaxation so bumps feel firm while rebounds settle quickly.
 */
export interface WheelConfig {
  readonly id: WheelId;
  /** Where the suspension spring attaches to the chassis (local space). */
  readonly anchor: WheelAnchor;
  /** Tyre radius in metres. */
  readonly radius: number;
  /** Tyre width in metres (visual + nominal contact area). */
  readonly width: number;
  /** Spring rest length (fully extended) in metres. */
  readonly suspensionRestLength: number;
  /** Maximum compression of the spring in metres. */
  readonly suspensionTravel: number;
  /** Spring stiffness in N/m. */
  readonly springStrength: number;
  /** Damping coefficient while compressing (N·s/m). */
  readonly dampingCompression: number;
  /** Damping coefficient while extending (N·s/m). */
  readonly dampingRelaxation: number;
  /** Longitudinal friction grip coefficient (driving / braking). */
  readonly longitudinalGrip: number;
  /** Lateral friction grip coefficient (cornering). */
  readonly lateralGrip: number;
  /** Global multiplier applied to all tyre forces on this wheel. */
  readonly frictionMultiplier: number;
  /** Rolling-resistance coefficient (multiplies the wheel load). */
  readonly rollingResistance: number;
  /** Whether the powertrain drives this wheel. */
  readonly driven: boolean;
  /** Whether steering rotates this wheel around the up axis. */
  readonly steered: boolean;
  /** Whether the handbrake locks this wheel. */
  readonly handbrake: boolean;
}
