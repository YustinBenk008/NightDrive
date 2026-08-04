import type { AudioConfigBundle } from '@/config/audioConfig';
import type { AudioAssetLoader } from '@/audio/AudioAssetLoader';
import type { EngineAudioControllerSnapshot } from '@/audio/vehicle/EngineAudioController';
import type { CameraMode } from '@/camera/CameraMode';
import type { VehicleInputState } from '@/input/VehicleInputState';
import type { VehicleMotionState } from '@/vehicle/VehicleMotionState';
import type { WheelStateData } from '@/vehicle/WheelState';
import type { Vec3 } from '@/vehicle/VehicleMath';
import { estimateEngineAudioState, type EngineAudioState } from '@/audio/vehicle/EngineAudioState';
import { EngineAudioController } from '@/audio/vehicle/EngineAudioController';
import { RoadNoiseController } from '@/audio/vehicle/RoadNoiseController';
import { WindAudioController } from '@/audio/vehicle/WindAudioController';
import { TireAudioController } from '@/audio/vehicle/TireAudioController';
import { CollisionAudioController } from '@/audio/vehicle/CollisionAudioController';

export interface VehicleAudioTelemetry {
  readonly motion: VehicleMotionState;
  readonly wheelStates: readonly WheelStateData[];
  readonly input: Pick<VehicleInputState, 'throttle' | 'brake' | 'handbrake'>;
  readonly cameraMode: CameraMode;
  /** World-space linear velocity (for impact sensing). */
  readonly velocity: Vec3;
}

export interface VehicleAudioControllerSnapshot {
  readonly estimatedRpm: number;
  readonly normalizedRpm: number;
  readonly throttle: number;
  readonly load: number;
  readonly moving: boolean;
  readonly reversing: boolean;
  readonly engine: EngineAudioControllerSnapshot;
  readonly roadVolume: number;
  readonly windVolume: number;
  readonly tireVolume: number;
  readonly tireSlip: number;
  readonly lastImpactIntensity: number;
  readonly impactCount: number;
  readonly cameraMode: CameraMode;
}

/**
 * Top-level vehicle audio coordinator. Consumes the shared telemetry every
 * visual frame and drives the engine, road, wind, tire and collision
 * controllers. Pure derivation (RPM, gains) lives in EngineAudioState.
 */
export class VehicleAudioController {
  readonly engine: EngineAudioController;
  readonly road: RoadNoiseController;
  readonly wind: WindAudioController;
  readonly tires: TireAudioController;
  readonly collisions: CollisionAudioController;
  private readonly config: AudioConfigBundle;
  private lastInput = { throttle: 0, brake: 0, handbrake: false };
  private lastState: EngineAudioState = {
    normalizedRpm: 0,
    estimatedRpm: 0,
    throttle: 0,
    load: 0,
    moving: false,
    reversing: false,
  };
  private lastCameraMode: CameraMode = 'driver';
  private prevVelocity: Vec3 = { x: 0, y: 0, z: 0 };
  private hasPrevVelocity = false;

  constructor(config: AudioConfigBundle) {
    this.config = config;
    this.engine = new EngineAudioController(config.engine);
    this.road = new RoadNoiseController(config.road);
    this.wind = new WindAudioController(config.wind);
    this.tires = new TireAudioController(config.tire);
    this.collisions = new CollisionAudioController(config.collision);
  }

  async initialize(loader: AudioAssetLoader): Promise<void> {
    const r = this.config.resources;
    await Promise.all([
      this.engine.initialize(loader, (id) => {
        switch (id) {
          case 'idle':
            return r.engineIdle;
          case 'low':
            return r.engineLow;
          case 'mid':
            return r.engineMid;
          case 'high':
            return r.engineHigh;
          case 'load':
            return r.engineLoad;
        }
      }),
      this.road.initialize(loader, r.road),
      this.wind.initialize(loader, r.wind),
      this.tires.initialize(loader, r.tireScreech),
      this.collisions.initialize(loader, [r.collisionPrimary, r.collisionSecondary]),
    ]);
  }

  start(): void {
    this.engine.start();
    this.road.start();
    this.wind.start();
    this.tires.start();
  }

  pause(): void {
    this.engine.pause();
    this.road.pause();
    this.wind.pause();
    this.tires.pause();
  }

  resume(): void {
    this.engine.resume();
    this.road.resume();
    this.wind.resume();
    this.tires.resume();
  }

  stop(): void {
    this.engine.stop();
    this.road.stop();
    this.wind.stop();
    this.tires.stop();
  }

  /** Visual-rate update. Uses the last velocity sample for collision sensing. */
  update(telemetry: VehicleAudioTelemetry, dt: number, elapsed: number): void {
    this.lastInput = { ...telemetry.input };
    this.lastCameraMode = telemetry.cameraMode;

    const state = estimateEngineAudioState(telemetry.motion, this.lastInput, this.config.engine);
    this.lastState = state;

    this.engine.update(state, dt, telemetry.cameraMode);
    this.road.update(telemetry.motion, telemetry.wheelStates, dt, telemetry.cameraMode);
    this.wind.update(telemetry.motion, dt, telemetry.cameraMode);
    this.tires.update(telemetry.motion, telemetry.wheelStates, dt, telemetry.cameraMode);
    this.collisions.advanceTime(elapsed);

    if (this.hasPrevVelocity) {
      this.collisions.update({
        previousVelocity: this.prevVelocity,
        currentVelocity: telemetry.velocity,
        dt,
        braking: telemetry.input.brake > 0,
        grounded: telemetry.motion.groundedWheelCount > 0,
      });
    }
    this.prevVelocity = { ...telemetry.velocity };
    this.hasPrevVelocity = true;
  }

  /** Resets collision sensing (e.g. after a vehicle reset). */
  resetSensing(): void {
    this.hasPrevVelocity = false;
    this.collisions.advanceTime(0);
  }

  getSnapshot(): VehicleAudioControllerSnapshot {
    return {
      estimatedRpm: this.lastState.estimatedRpm,
      normalizedRpm: this.lastState.normalizedRpm,
      throttle: this.lastState.throttle,
      load: this.lastState.load,
      moving: this.lastState.moving,
      reversing: this.lastState.reversing,
      engine: this.engine.getSnapshot(),
      roadVolume: this.road.getVolume(),
      windVolume: this.wind.getVolume(),
      tireVolume: this.tires.getVolume(),
      tireSlip: this.tires.getSlip(),
      lastImpactIntensity: this.collisions.getSnapshot().lastImpactIntensity,
      impactCount: this.collisions.getSnapshot().totalImpacts,
      cameraMode: this.lastCameraMode,
    };
  }

  dispose(): void {
    this.engine.dispose();
    this.road.dispose();
    this.wind.dispose();
    this.tires.dispose();
    this.collisions.dispose();
  }
}
