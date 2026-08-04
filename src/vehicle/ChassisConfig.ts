export interface ChassisConfig {
  readonly size: {
    readonly width: number;
    readonly height: number;
    readonly length: number;
  };
  readonly massKg: number;
  readonly spawnPosition: { x: number; y: number; z: number };
  readonly spawnRotation: { x: number; y: number; z: number; w: number };
  readonly centerOfMassOffset: { x: number; y: number; z: number };
  readonly linearDamping: number;
  readonly angularDamping: number;
  readonly friction: number;
  readonly restitution: number;
  readonly canSleep: boolean;
  readonly ccdEnabled: boolean;
  readonly upsideDownThreshold: number;
}

export const defaultChassisConfig: ChassisConfig = {
  size: {
    width: 1.8,
    height: 1.2,
    length: 4.5,
  },
  massKg: 1200,
  spawnPosition: { x: 0, y: 1.5, z: -5 },
  spawnRotation: { x: 0, y: 0, z: 0, w: 1 },
  centerOfMassOffset: { x: 0, y: -0.3, z: 0 },
  linearDamping: 0.3,
  angularDamping: 0.5,
  friction: 0.8,
  restitution: 0.1,
  canSleep: false,
  ccdEnabled: false,
  upsideDownThreshold: -0.5,
};
