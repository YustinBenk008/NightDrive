export interface CameraVector3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface CameraQuaternion {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
}

export interface CameraAccessibilityConfig {
  readonly reducedMotion: boolean;
  readonly motionIntensity: number;
  readonly vibrationEnabled: boolean;
  readonly dynamicFovEnabled: boolean;
}

/** Tuning for the driver, chase, and debug camera controllers. */
export interface DriverCameraConfig {
  readonly seat: {
    readonly position: CameraVector3;
    readonly rotation: CameraQuaternion;
  };
  readonly fov: number;
  readonly speedFovDelta?: number;
  readonly yawLimitLeftDeg: number;
  readonly yawLimitRightDeg: number;
  readonly pitchLimitUpDeg: number;
  readonly pitchLimitDownDeg: number;
  readonly lookSensitivity: number;
  readonly manualRecenterSpeed: number;
  readonly autoRecenterSpeed: number;
  readonly autoRecenterDelay: number;
  readonly smoothing: {
    readonly base: number;
    readonly motion: number;
    readonly look: number;
    readonly shake: number;
  };
  readonly motion: {
    readonly pitchStrength: number;
    readonly rollStrength: number;
    readonly yawStrength: number;
    readonly maxPitchDeg: number;
    readonly maxRollDeg: number;
    readonly maxYawDeg: number;
  };
  readonly chase: {
    readonly offset: CameraVector3;
    readonly smoothing: number;
  };
  readonly minZ: number;
  readonly maxZ: number;
  readonly vibration: {
    readonly frequencyHz: number;
    readonly positionAmplitude: number;
    readonly rotationAmplitudeDeg: number;
    readonly seed: number;
  };
}

export const defaultCameraAccessibility: CameraAccessibilityConfig = {
  reducedMotion: false,
  motionIntensity: 1,
  vibrationEnabled: true,
  dynamicFovEnabled: true,
};

export const defaultCameraConfig: DriverCameraConfig = {
  seat: {
    position: { x: -0.32, y: 0.82, z: 0.56 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
  },
  fov: 1.12,
  speedFovDelta: 0.1,
  yawLimitLeftDeg: 110,
  yawLimitRightDeg: 110,
  pitchLimitUpDeg: 50,
  pitchLimitDownDeg: 42,
  lookSensitivity: 0.0022,
  manualRecenterSpeed: 4.5,
  autoRecenterSpeed: 1.8,
  autoRecenterDelay: 1.2,
  smoothing: { base: 14, motion: 10, look: 20, shake: 24 },
  motion: {
    pitchStrength: 0.012,
    rollStrength: 0.045,
    yawStrength: 0.02,
    maxPitchDeg: 2,
    maxRollDeg: 5,
    maxYawDeg: 2,
  },
  chase: {
    offset: { x: 0, y: 2.4, z: -6.4 },
    smoothing: 7,
  },
  minZ: 0.08,
  maxZ: 500,
  vibration: {
    frequencyHz: 13,
    positionAmplitude: 0.006,
    rotationAmplitudeDeg: 0.14,
    seed: 271828,
  },
};

function assertFinite(value: number, name: string): void {
  if (!Number.isFinite(value)) throw new Error(`${name} must be finite`);
}

function assertPositive(value: number, name: string): void {
  assertFinite(value, name);
  if (value <= 0) throw new Error(`${name} must be positive`);
}

function assertNonNegative(value: number, name: string): void {
  assertFinite(value, name);
  if (value < 0) throw new Error(`${name} must be >= 0`);
}

function validateVector(vector: CameraVector3, name: string): void {
  assertFinite(vector.x, `${name}.x`);
  assertFinite(vector.y, `${name}.y`);
  assertFinite(vector.z, `${name}.z`);
}

function validateAccessibility(config: CameraAccessibilityConfig): void {
  assertFinite(config.motionIntensity, 'accessibility.motionIntensity');
  if (config.motionIntensity < 0 || config.motionIntensity > 1) {
    throw new Error('accessibility.motionIntensity must be within [0, 1]');
  }
}

/** Validates camera tuning and accessibility overrides before a controller uses them. */
export function validateCameraConfig(
  config: DriverCameraConfig,
  accessibility: CameraAccessibilityConfig = defaultCameraAccessibility,
): void {
  validateVector(config.seat.position, 'seat.position');
  assertFinite(config.seat.rotation.x, 'seat.rotation.x');
  assertFinite(config.seat.rotation.y, 'seat.rotation.y');
  assertFinite(config.seat.rotation.z, 'seat.rotation.z');
  assertFinite(config.seat.rotation.w, 'seat.rotation.w');
  assertPositive(config.fov, 'fov');
  if (config.speedFovDelta !== undefined) assertFinite(config.speedFovDelta, 'speedFovDelta');
  assertPositive(config.yawLimitLeftDeg, 'yawLimitLeftDeg');
  assertPositive(config.yawLimitRightDeg, 'yawLimitRightDeg');
  assertPositive(config.pitchLimitUpDeg, 'pitchLimitUpDeg');
  assertPositive(config.pitchLimitDownDeg, 'pitchLimitDownDeg');
  assertPositive(config.lookSensitivity, 'lookSensitivity');
  assertPositive(config.manualRecenterSpeed, 'manualRecenterSpeed');
  assertPositive(config.autoRecenterSpeed, 'autoRecenterSpeed');
  assertFinite(config.autoRecenterDelay, 'autoRecenterDelay');
  if (config.autoRecenterDelay < 0) throw new Error('autoRecenterDelay must be >= 0');

  assertPositive(config.smoothing.base, 'smoothing.base');
  assertPositive(config.smoothing.motion, 'smoothing.motion');
  assertPositive(config.smoothing.look, 'smoothing.look');
  assertPositive(config.smoothing.shake, 'smoothing.shake');
  assertNonNegative(config.motion.pitchStrength, 'motion.pitchStrength');
  assertNonNegative(config.motion.rollStrength, 'motion.rollStrength');
  assertNonNegative(config.motion.yawStrength, 'motion.yawStrength');
  assertPositive(config.motion.maxPitchDeg, 'motion.maxPitchDeg');
  assertPositive(config.motion.maxRollDeg, 'motion.maxRollDeg');
  assertPositive(config.motion.maxYawDeg, 'motion.maxYawDeg');
  validateVector(config.chase.offset, 'chase.offset');
  assertPositive(config.chase.smoothing, 'chase.smoothing');
  assertPositive(config.minZ, 'minZ');
  assertPositive(config.maxZ, 'maxZ');
  if (config.maxZ <= config.minZ) throw new Error('maxZ must be greater than minZ');
  assertPositive(config.vibration.frequencyHz, 'vibration.frequencyHz');
  assertNonNegative(config.vibration.positionAmplitude, 'vibration.positionAmplitude');
  assertNonNegative(config.vibration.rotationAmplitudeDeg, 'vibration.rotationAmplitudeDeg');
  assertFinite(config.vibration.seed, 'vibration.seed');
  validateAccessibility(accessibility);
}
