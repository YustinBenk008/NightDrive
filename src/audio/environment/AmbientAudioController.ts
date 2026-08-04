import type { AmbientAudioConfig } from '@/config/audioConfig';
import type { GameLoopSound } from '@/audio/engine/GameAudioEngine';
import type { AudioAssetLoader } from '@/audio/AudioAssetLoader';
import { dampExp } from '@/audio/vehicle/EngineAudioState';

const AMBIENT_FADE_SMOOTHING = 2;

/**
 * Night environment ambience. Fades in once the audio session is active so the
 * night is never silent, but stays far below the vehicle layers in the mix.
 */
export class AmbientAudioController {
  private readonly config: AmbientAudioConfig;
  private sound: GameLoopSound | null = null;
  private current = 0;
  private missing = false;
  private active = false;

  constructor(config: AmbientAudioConfig) {
    this.config = config;
  }

  async initialize(loader: AudioAssetLoader, url: string): Promise<void> {
    const sound = await loader.loadLoop({
      id: 'ambient',
      url,
      bus: 'environment',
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

  update(dt: number): number {
    const target = this.active ? this.config.volume : 0;
    this.current = dampExp(this.current, target, AMBIENT_FADE_SMOOTHING, dt);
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
