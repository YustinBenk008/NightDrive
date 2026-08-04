import type { WindAudioConfig } from '@/config/audioConfig';
import type { GameLoopSound } from '@/audio/engine/GameAudioEngine';
import type { AudioAssetLoader } from '@/audio/AudioAssetLoader';
import { dampExp } from '@/audio/vehicle/EngineAudioState';
import type { CameraMode } from '@/camera/CameraMode';
import type { VehicleMotionState } from '@/vehicle/VehicleMotionState';

const WIND_SMOOTHING = 3;

/**
 * Wind loop. Appears only at medium/high speeds, is weaker inside the cabin
 * than outside, and never covers the engine (its ceiling is well below the
 * engine bus level in the mix).
 */
export class WindAudioController {
  private readonly config: WindAudioConfig;
  private sound: GameLoopSound | null = null;
  private current = 0;
  private missing = false;
  private active = false;

  constructor(config: WindAudioConfig) {
    this.config = config;
  }

  async initialize(loader: AudioAssetLoader, url: string): Promise<void> {
    const sound = await loader.loadLoop({ id: 'wind', url, bus: 'vehicle', loop: true, volume: 0 });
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

  update(motion: VehicleMotionState, dt: number, cameraMode: CameraMode): number {
    const speed = Number.isFinite(motion.speedMetersPerSecond)
      ? Math.abs(motion.speedMetersPerSecond)
      : 0;
    const span = Math.max(this.config.fullSpeedMps - this.config.startSpeedMps, 1e-6);
    const normalized = Math.min(Math.max((speed - this.config.startSpeedMps) / span, 0), 1);
    const cameraGain = cameraMode === 'chase' ? this.config.chaseGain : this.config.driverGain;
    const target = normalized * normalized * this.config.maxVolume * cameraGain;
    this.current = dampExp(this.current, target, WIND_SMOOTHING, dt);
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
