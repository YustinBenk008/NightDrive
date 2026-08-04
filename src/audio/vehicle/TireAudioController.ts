import type { TireAudioConfig } from '@/config/audioConfig';
import type { GameLoopSound } from '@/audio/engine/GameAudioEngine';
import type { AudioAssetLoader } from '@/audio/AudioAssetLoader';
import { dampExp } from '@/audio/vehicle/EngineAudioState';
import type { VehicleMotionState } from '@/vehicle/VehicleMotionState';
import type { WheelStateData } from '@/vehicle/WheelState';

const TIRE_SMOOTHING = 6;
const TIRE_CAMERA_GAIN: Record<string, number> = { driver: 1, chase: 0.8, debug: 0.9 };

/**
 * Aggregate tyre screech loop. Slip is the maximum lateral speed across the
 * grounded wheels, blended with a handbrake boost. Volume fades in over a slip
 * window so normal cornering stays quiet and only heavy slides squeal. A
 * single loop avoids four competing screech layers.
 */
export class TireAudioController {
  private readonly config: TireAudioConfig;
  private sound: GameLoopSound | null = null;
  private current = 0;
  private slip = 0;
  private missing = false;
  private active = false;

  constructor(config: TireAudioConfig) {
    this.config = config;
  }

  async initialize(loader: AudioAssetLoader, url: string): Promise<void> {
    const sound = await loader.loadLoop({
      id: 'tire-screech',
      url,
      bus: 'tires',
      loop: true,
      volume: 0,
    });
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
    cameraMode: string,
  ): number {
    const speed = Number.isFinite(motion.speedMetersPerSecond)
      ? Math.abs(motion.speedMetersPerSecond)
      : 0;

    let maxLateral = 0;
    let grounded = 0;
    for (const wheel of wheelStates) {
      if (wheel.contact) grounded++;
      maxLateral = Math.max(maxLateral, Math.abs(wheel.lateralSpeed));
    }

    // Do not screech while (nearly) stationary or fully airborne.
    const speedGate = speed > this.config.minSpeedMps ? 1 : 0;
    const groundedGate = grounded > 0 ? 1 : 0;

    const slipSpan = Math.max(this.config.slipFull - this.config.slipStart, 1e-6);
    const slipFactor = Math.min(Math.max((maxLateral - this.config.slipStart) / slipSpan, 0), 1);
    const handbrakeBoost = motion.handbrake ? this.config.handbrakeBoost : 0;
    const cameraGain = TIRE_CAMERA_GAIN[cameraMode] ?? 1;

    const target =
      Math.min(slipFactor + handbrakeBoost, 1) *
      this.config.maxVolume *
      speedGate *
      groundedGate *
      cameraGain;
    this.current = dampExp(this.current, target, TIRE_SMOOTHING, dt);
    this.slip = maxLateral;
    this.sound?.setVolume(this.current);
    return this.current;
  }

  getVolume(): number {
    return this.current;
  }

  getSlip(): number {
    return this.slip;
  }

  isMissing(): boolean {
    return this.missing;
  }

  dispose(): void {
    this.sound?.dispose();
    this.sound = null;
  }
}
