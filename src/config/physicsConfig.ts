export interface PhysicsConfig {
  readonly gravity: {
    readonly x: number;
    readonly y: number;
    readonly z: number;
  };
  readonly fixedTimestep: number;
  readonly maxSubSteps: number;
  readonly maxAccumulatedTime: number;
  readonly sleepEnabled: boolean;
  readonly debugEnabled: boolean;
}

export const defaultPhysicsConfig: PhysicsConfig = {
  gravity: { x: 0, y: -9.81, z: 0 },
  fixedTimestep: 1 / 60,
  maxSubSteps: 8,
  maxAccumulatedTime: 0.25,
  sleepEnabled: true,
  debugEnabled: import.meta.env.DEV,
};
