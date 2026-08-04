import type { WheelConfig, WheelId } from '../vehicle/WheelConfig';

/**
 * Central tuning table for the drivable vehicle.
 *
 * Values are split into: rigid body / chassis parameters, suspension
 * corner parameters (via `WheelConfig`), powertrain forces, and steering.
 */
export interface VehicleConfig {
  readonly body: {
    readonly width: number;
    readonly height: number;
    readonly length: number;
    readonly massKg: number;
    readonly centerOfMassOffset: { x: number; y: number; z: number };
    readonly linearDamping: number;
    readonly angularDamping: number;
    readonly friction: number;
    readonly restitution: number;
    readonly spawnPosition: { x: number; y: number; z: number };
    readonly spawnRotation: { x: number; y: number; z: number; w: number };
    readonly upsideDownThreshold: number;
  };
  /** World gravity (positive scalar, applied along -Y). */
  readonly gravity: number;
  /** Per-corner suspension and tyre definitions. */
  readonly wheels: readonly WheelConfig[];
  /** Maximum longitudinal force available for acceleration (N). */
  readonly engineForce: number;
  /** Maximum longitudinal force available for reversing (N). */
  readonly reverseForce: number;
  /** Speed cap for the drive force (m/s). */
  readonly maxForwardSpeed: number;
  /** Speed cap for the reverse force (m/s). */
  readonly maxReverseSpeed: number;
  /** Total service brake force available across both axles (N). */
  readonly brakeForce: number;
  /** Fraction of the brake force given to the front axle (0..1). */
  readonly brakeBiasFront: number;
  /**
   * Below this forward speed (m/s) the service brake stops and the
   * reverse transition zone begins. Keeps the car from switching to
   * reverse before it is actually stopped.
   */
  readonly reverseEngageSpeed: number;
  /** How long brake must be held at rest before reverse engages (s). */
  readonly reverseEngageDelay: number;
  /** Handbrake lock force (N). */
  readonly handbrakeForce: number;
  /** Lateral grip multiplier while the handbrake is held. */
  readonly handbrakeGripMultiplier: number;
  /** Quadratic aerodynamic drag coefficient (N·s²/m²). */
  readonly aerodynamicDragCoefficient: number;
  /** Downforce coefficient: F_down = c · speed² (N). */
  readonly downforceCoefficient: number;
  /** Steering angle at low speed (rad). */
  readonly maxSteerAngle: number;
  /** Steering angle once `steerReductionSpeed` is reached (rad). */
  readonly highSpeedSteerAngle: number;
  /** Speed (m/s) at which steering is fully reduced. */
  readonly steerReductionSpeed: number;
  /** Lateral slip stiffness shared by all tyres (see TireForceSystem). */
  readonly lateralStiffness: number;
  /** Per-wheel suspension force clamp (N); prevents launch from bumps. */
  readonly maxSuspensionForce: number;
  /** Absolute angular velocity cap (rad/s); prevents violent spins. */
  readonly maxAngularSpeed: number;
  /** Yaw stabiliser strength (N·m per rad/s of excess yaw rate). */
  readonly yawDampingTorque: number;
  /** Cap for the yaw stabiliser torque (N·m). */
  readonly maxYawAssistTorque: number;
}

/**
 * Builds a wheel config for the default vehicle, keeping the four corners
 * in sync. `id` and the lateral anchor offset are filled automatically.
 */
export function makeWheel(
  id: WheelId,
  anchorX: number,
  anchorZ: number,
  partial: Partial<WheelConfig> = {},
): WheelConfig {
  const base: WheelConfig = {
    id,
    anchor: { x: anchorX, y: -0.3, z: anchorZ },
    radius: 0.32,
    width: 0.26,
    suspensionRestLength: 0.25,
    suspensionTravel: 0.2,
    springStrength: 55000,
    dampingCompression: 4800,
    dampingRelaxation: 4800,
    longitudinalGrip: 1.3,
    lateralGrip: 1.9,
    frictionMultiplier: 1.0,
    rollingResistance: 0.015,
    driven: false,
    steered: false,
    handbrake: false,
  };
  return { ...base, ...partial };
}

const wheelbase = 2.6;
const trackWidth = 0.78;

export const defaultVehicleConfig: VehicleConfig = {
  body: {
    width: 1.8,
    height: 1.2,
    length: 4.5,
    massKg: 1350,
    centerOfMassOffset: { x: 0, y: -0.42, z: 0 },
    linearDamping: 0.3,
    angularDamping: 0.7,
    friction: 0.8,
    restitution: 0.05,
    spawnPosition: { x: 0, y: 1.5, z: -5 },
    spawnRotation: { x: 0, y: 0, z: 0, w: 1 },
    upsideDownThreshold: -0.5,
  },
  gravity: 9.81,
  wheels: [
    // Front axle: firmer spring + compression damping (dive control),
    // slightly higher lateral grip (stable understeer).
    makeWheel('front-left', -trackWidth, wheelbase / 2, {
      steered: true,
      springStrength: 60000,
      dampingCompression: 5200,
      dampingRelaxation: 4800,
      lateralGrip: 2.0,
    }),
    makeWheel('front-right', trackWidth, wheelbase / 2, {
      steered: true,
      springStrength: 60000,
      dampingCompression: 5200,
      dampingRelaxation: 4800,
      lateralGrip: 2.0,
    }),
    // Rear axle: softer spring + strong rebound damping (controls rear
    // extension / lift under braking), driven + handbrake wheels.
    makeWheel('rear-left', -trackWidth, -wheelbase / 2, {
      driven: true,
      handbrake: true,
      springStrength: 52000,
      dampingCompression: 4800,
      dampingRelaxation: 6000,
      lateralGrip: 1.8,
    }),
    makeWheel('rear-right', trackWidth, -wheelbase / 2, {
      driven: true,
      handbrake: true,
      springStrength: 52000,
      dampingCompression: 4800,
      dampingRelaxation: 6000,
      lateralGrip: 1.8,
    }),
  ],
  engineForce: 7000,
  reverseForce: 3000,
  maxForwardSpeed: 50,
  maxReverseSpeed: 10,
  brakeForce: 8000,
  brakeBiasFront: 0.65,
  reverseEngageSpeed: 0.25,
  reverseEngageDelay: 0.4,
  handbrakeForce: 6000,
  handbrakeGripMultiplier: 0.45,
  aerodynamicDragCoefficient: 0.6,
  downforceCoefficient: 4.0,
  maxSteerAngle: 0.5,
  highSpeedSteerAngle: 0.12,
  steerReductionSpeed: 22,
  lateralStiffness: 1.5,
  maxSuspensionForce: 8000,
  maxAngularSpeed: 5.0,
  yawDampingTorque: 1200,
  maxYawAssistTorque: 4000,
};

const VALID_WHEEL_IDS: readonly WheelId[] = [
  'front-left',
  'front-right',
  'rear-left',
  'rear-right',
];

/**
 * Validates a vehicle config. Throws on structural or out-of-range issues
 * so mis-tuning fails fast instead of producing janky physics.
 */
export function validateVehicleConfig(config: VehicleConfig): void {
  const { body } = config;
  if (body.massKg <= 0) throw new Error('body.massKg must be positive');
  if (body.centerOfMassOffset.y > -0.1) {
    throw new Error('centerOfMassOffset.y must keep the centre of mass low (<= -0.1)');
  }
  if (config.gravity <= 0) throw new Error('gravity must be positive');

  if (config.wheels.length !== 4) {
    throw new Error(`expected 4 wheels, got ${config.wheels.length}`);
  }
  for (const w of config.wheels) {
    if (!VALID_WHEEL_IDS.includes(w.id)) throw new Error(`invalid wheel id "${w.id}"`);
    if (w.springStrength <= 0) throw new Error(`${w.id}: springStrength must be positive`);
    if (w.dampingCompression < 0 || w.dampingRelaxation < 0) {
      throw new Error(`${w.id}: damping must be non-negative`);
    }
    if (w.suspensionTravel <= 0) throw new Error(`${w.id}: suspensionTravel must be positive`);
    if (w.suspensionRestLength < 0) throw new Error(`${w.id}: suspensionRestLength must be >= 0`);
    if (w.radius <= 0) throw new Error(`${w.id}: radius must be positive`);
    if (w.longitudinalGrip < 0 || w.lateralGrip < 0) {
      throw new Error(`${w.id}: grip values must be non-negative`);
    }
    if (w.frictionMultiplier <= 0) throw new Error(`${w.id}: frictionMultiplier must be positive`);
  }

  if (config.brakeForce <= 0) throw new Error('brakeForce must be positive');
  if (config.brakeBiasFront < 0 || config.brakeBiasFront > 1) {
    throw new Error('brakeBiasFront must be within [0, 1]');
  }
  if (config.reverseEngageSpeed < 0) throw new Error('reverseEngageSpeed must be >= 0');
  if (config.reverseEngageDelay < 0) throw new Error('reverseEngageDelay must be >= 0');
  if (config.maxSteerAngle <= 0) throw new Error('maxSteerAngle must be positive');
  if (config.maxSuspensionForce <= 0) throw new Error('maxSuspensionForce must be positive');
  if (config.maxAngularSpeed <= 0) throw new Error('maxAngularSpeed must be positive');
  if (config.lateralStiffness <= 0) throw new Error('lateralStiffness must be positive');
}
