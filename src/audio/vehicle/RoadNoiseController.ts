import type { RoadNoiseConfig } from '@/config/audioConfig';
import type { GameLoopSound } from '@/audio/engine/GameAudioEngine';
import type { AudioAssetLoader } from '@/audio/AudioAssetLoader';
import { dampExp } from '@/audio/vehicle/EngineAudioState';
import type { CameraMode } from '@/camera/CameraMode';
import type { VehicleMotionState } from '@/vehicle/VehicleMotionState';
import type { WheelStateData } from '@/vehicle/WheelState';

const ROAD_SMOOTHING = 5;
const ROAD_CAMERA_GAIN: Record<CameraMode, number> = { driver: 1, chase: 0.75, debug: 0.8 };

/**
 * Tyre rolling loop. The volume rises with |speed|, is reduced in the air,
 * and is scaled by camera mode (slightly quieter from the chase view).
 */
export class RoadNoiseController {
  private readonly config: RoadNoiseConfig;
  private sound: GameLoopSound | null = null;
  private current = 0;
  private missing = false;
  private active = false;

  constructor(config: RoadNoiseConfig) {
    this.config = config;
  }

  async initialize(loader: AudioAssetLoader, url: string): Promise<void> {
    const sound = await loader.loadLoop({ id: 'road', url, bus: 'road', loop: true, volume: 0 });
    if (sound) this.sound = sound;
    else this.missing = true;
  }

  start(): void {
    if (this.active) return;
    this.active = true;
    this.sound?.play();
  }

  pause(): void {
    this.sound?.pause();
  }

  resume(): void {
    if (!this.active) return;
    this.sound?.resume();
  }

  stop(): void {
    this.active = false;
    this.sound?.stop();
  }

  update(
    motion: VehicleMotionState,
    wheelStates: readonly WheelStateData[],
    dt: number,
    cameraMode: CameraMode,
  ): number {
    const speed = Number.isFinite(motion.speedMetersPerSecond)
      ? Math.abs(motion.speedMetersPerSecond)
      : 0;
    const groundedFactor =
      1 -
      (1 - this.config.airborneMultiplier) *
        Math.min(
          Math.max(
            (wheelStates.length - motion.groundedWheelCount) / Math.max(wheelStates.length, 1),
            0,
          ),
          1,
        );

    const normalized = Math.min(
      Math.max(
        (speed - this.config.minSpeedMps) /
          Math.max(this.config.maxSpeedMps - this.config.minSpeedMps, 1e-6),
        0,
      ),
      1,
    );
    const cameraGain = ROAD_CAMERA_GAIN[cameraMode] ?? 1;
    const target = normalized * this.config.maxVolume * groundedFactor * cameraGain;
    this.current = dampExp(this.current, target, ROAD_SMOOTHING, dt);
    this.sound?.setVolume(this.current);
    return this.current;
  }

  getVolume(): number {
    return this.current;
  }

  isMissing(): boolean {
    return this.missing;
  }

  dispose(): void {
    this.sound?.dispose();
    this.sound = null;
  }
}
