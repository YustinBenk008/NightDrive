import type { SpatialSourceConfig } from '@/config/audioConfig';
import type { GameOneShotSound } from '@/audio/engine/GameAudioEngine';
import type { AudioAssetLoader } from '@/audio/AudioAssetLoader';
import type { Vec3 } from '@/vehicle/VehicleMath';

/** Instances used to loop the spatial drone (max-instance retrigger). */
const LOOP_INSTANCES = 2;

export interface SpatialSourceSnapshot {
  readonly position: Vec3;
  readonly active: boolean;
}

/**
 * A fixed-position looping environmental sound (e.g. the powerline hum at a
 * distance). Loops via maxInstances (the backend re-triggers the buffer), so
 * it uses the one-shot sound type.
 */
export class SpatialAudioSource {
  readonly id: string;
  readonly position: Vec3;
  private readonly config: SpatialSourceConfig;
  private sound: GameOneShotSound | null = null;
  private missing = false;
  private active = false;

  constructor(id: string, position: Vec3, config: SpatialSourceConfig) {
    this.id = id;
    this.position = position;
    this.config = config;
  }

  async initialize(loader: AudioAssetLoader, url: string): Promise<void> {
    const sound = await loader.loadOneShot({
      id: `${this.id}-spatial`,
      url,
      bus: this.config.bus,
      maxInstances: LOOP_INSTANCES,
      volume: this.config.volume,
      spatial: {
        position: this.position,
        minDistance: this.config.minDistance,
        maxDistance: this.config.maxDistance,
        rolloffFactor: this.config.rolloffFactor,
        distanceModel: this.config.distanceModel,
        panningEnabled: this.config.panningEnabled,
      },
    });
    if (sound) this.sound = sound;
    else this.missing = true;
  }

  start(): void {
    if (this.active || this.missing || !this.sound) return;
    this.active = true;
    this.sound.play();
  }

  pause(): void {
    this.active = false;
  }

  resume(): void {
    this.start();
  }

  stop(): void {
    this.active = false;
  }

  isActive(): boolean {
    return this.active;
  }

  isMissing(): boolean {
    return this.missing;
  }

  getSnapshot(): SpatialSourceSnapshot {
    return { position: { ...this.position }, active: this.active };
  }

  dispose(): void {
    this.sound?.dispose();
    this.sound = null;
  }
}
