import type { EngineAudioConfig, EngineAudioLayerConfig } from '@/config/audioConfig';
import type { GameLoopSound } from '@/audio/engine/GameAudioEngine';
import type { AudioAssetLoader } from '@/audio/AudioAssetLoader';
import {
  dampExp,
  computeEngineLayerGains,
  layerPlaybackRate,
  type EngineAudioState,
  type EngineLayerVolumeResult,
} from '@/audio/vehicle/EngineAudioState';
import type { CameraMode } from '@/camera/CameraMode';

export interface EngineAudioControllerSnapshot {
  readonly layerGains: EngineLayerVolumeResult['gains'];
  readonly dominantLayer: EngineLayerVolumeResult['dominantLayer'];
  readonly gainSum: number;
  readonly estimatedRpm: number;
  readonly normalizedRpm: number;
  readonly playbackRate: number;
  readonly engineVolume: number;
  readonly activeLayers: number;
  readonly missingLayers: readonly string[];
}

/** Engine mix gain by camera mode (driver is damped/muffled, chase is open). */
const CAMERA_ENGINE_GAIN: Record<CameraMode, number> = { driver: 0.8, chase: 1, debug: 1 };
const LAYER_SMOOTHING = 8;
const PLAYBACK_SMOOTHING = 4;

/**
 * Layer-based engine audio. Each layer is a looping static sound that plays
 * continuously; per-frame the controller crossfades their volumes and pitches
 * the layer whose RPM window is active. Loops are never restarted on state
 * changes, which avoids the clicks caused by stop/start churn.
 */
export class EngineAudioController {
  private readonly config: EngineAudioConfig;
  private readonly layers = new Map<EngineAudioLayerConfig['id'], GameLoopSound>();
  private readonly missing = new Set<EngineAudioLayerConfig['id']>();
  private readonly currentVolume = new Map<EngineAudioLayerConfig['id'], number>();
  private readonly currentRate = new Map<EngineAudioLayerConfig['id'], number>();
  private estimatedRpm = 0;
  private normalizedRpm = 0;
  private playbackRate = 1;
  private dominantLayer: EngineAudioLayerConfig['id'] = 'idle';
  private layerGains: EngineLayerVolumeResult['gains'] = {
    idle: 0,
    low: 0,
    mid: 0,
    high: 0,
    load: 0,
  };
  private gainSum = 0;
  private engineVolume = 0;
  private playing = false;
  private active = false;

  constructor(config: EngineAudioConfig) {
    this.config = config;
    for (const layer of config.layers) {
      this.currentVolume.set(layer.id, 0);
      this.currentRate.set(layer.id, layer.minPlaybackRate);
    }
  }

  async initialize(
    loader: AudioAssetLoader,
    urlFor: (id: EngineAudioLayerConfig['id']) => string,
  ): Promise<void> {
    const tasks = this.config.layers.map(async (layer) => {
      const sound = await loader.loadLoop({
        id: `engine-${layer.id}`,
        url: urlFor(layer.id),
        bus: 'engine',
        loop: true,
        volume: 0,
        playbackRate: layer.minPlaybackRate,
      });
      if (sound) {
        this.layers.set(layer.id, sound);
      } else {
        this.missing.add(layer.id);
      }
    });
    await Promise.all(tasks);
  }

  get activeLayerCount(): number {
    return this.config.layers.length - this.missing.size;
  }

  start(): void {
    if (this.active) return;
    this.active = true;
    this.playing = true;
    for (const sound of this.layers.values()) sound.play();
  }

  setEnabled(enabled: boolean): void {
    this.active = enabled;
    if (enabled && this.playing) {
      for (const sound of this.layers.values()) {
        if (!sound.isPlaying) sound.play();
      }
    }
  }

  pause(): void {
    this.playing = false;
    for (const sound of this.layers.values()) sound.pause();
  }

  resume(): void {
    if (!this.active) return;
    this.playing = true;
    for (const sound of this.layers.values()) sound.resume();
  }

  stop(): void {
    this.playing = false;
    this.active = false;
    for (const sound of this.layers.values()) sound.stop();
  }

  update(state: EngineAudioState, dt: number, cameraMode: CameraMode): void {
    this.estimatedRpm = state.estimatedRpm;
    this.normalizedRpm = state.normalizedRpm;

    const mix = computeEngineLayerGains(state, this.config.layers);
    this.layerGains = mix.gains;
    this.gainSum = mix.gainSum;
    this.dominantLayer = mix.dominantLayer;

    const cameraGain = CAMERA_ENGINE_GAIN[cameraMode] ?? 1;
    let maxRate = this.playbackRate;

    for (const layer of this.config.layers) {
      const sound = this.layers.get(layer.id);
      if (!sound) continue;

      const targetVolume = mix.gains[layer.id] * layer.volume * cameraGain;
      const currentVolume = this.currentVolume.get(layer.id) ?? 0;
      const nextVolume = dampExp(currentVolume, targetVolume, LAYER_SMOOTHING, dt);
      this.currentVolume.set(layer.id, nextVolume);
      sound.setVolume(nextVolume);

      const targetRate = layerPlaybackRate(layer, state.normalizedRpm);
      const currentRate = this.currentRate.get(layer.id) ?? targetRate;
      const nextRate = dampExp(currentRate, targetRate, PLAYBACK_SMOOTHING, dt);
      this.currentRate.set(layer.id, nextRate);
      sound.setPlaybackRate(nextRate);
      if (mix.gains[layer.id] > 0.5) maxRate = nextRate;
    }

    this.playbackRate = maxRate;
    this.engineVolume =
      this.layerGains[this.dominantLayer] *
      this.config.layers.find((l) => l.id === this.dominantLayer)!.volume *
      cameraGain;
  }

  getSnapshot(): EngineAudioControllerSnapshot {
    return {
      layerGains: { ...this.layerGains },
      dominantLayer: this.dominantLayer,
      gainSum: this.gainSum,
      estimatedRpm: this.estimatedRpm,
      normalizedRpm: this.normalizedRpm,
      playbackRate: this.playbackRate,
      engineVolume: this.engineVolume,
      activeLayers: this.activeLayerCount,
      missingLayers: [...this.missing],
    };
  }

  dispose(): void {
    for (const sound of this.layers.values()) sound.dispose();
    this.layers.clear();
    this.currentVolume.clear();
    this.currentRate.clear();
  }
}
