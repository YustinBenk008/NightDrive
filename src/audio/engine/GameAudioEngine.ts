import type { AudioBusId } from '@/config/audioConfig';
import type { AudioRuntimeState } from '@/audio/AudioState';
import type { Vec3, Quat } from '@/vehicle/VehicleMath';

/**
 * Abstraction over the audio backend so the game never talks to Babylon
 * audio classes directly. Swapping WebAudio for another backend later means
 * implementing this interface once.
 */

export interface GameAudioBus {
  readonly id: AudioBusId;
  setVolume(volume: number, smoothingSeconds?: number): void;
  get volume(): number;
  setMuted(muted: boolean): void;
  isMuted(): boolean;
}

export interface GameLoopSound {
  play(): void;
  pause(): void;
  resume(): void;
  stop(): void;
  setVolume(volume: number, smoothingSeconds?: number): void;
  setPlaybackRate(rate: number): void;
  setLooping(looping: boolean): void;
  get isPlaying(): boolean;
  get state(): string;
  dispose(): void;
}

export interface GameOneShotSound {
  /** Triggers a new instance. Returns false if the per-sound instance cap was reached. */
  play(options?: { volume?: number; playbackRate?: number; startOffset?: number }): boolean;
  get activeInstanceCount(): number;
  dispose(): void;
}

export interface GameSpatialOptions {
  readonly position: Vec3;
  readonly minDistance: number;
  readonly maxDistance: number;
  readonly rolloffFactor: number;
  readonly distanceModel: 'linear' | 'inverse' | 'exponential';
  readonly panningEnabled: boolean;
}

export interface GameLoopSoundDescriptor {
  readonly id: string;
  readonly url: string;
  readonly bus: AudioBusId;
  readonly loop?: boolean;
  readonly volume?: number;
  readonly playbackRate?: number;
  readonly spatial?: GameSpatialOptions;
}

export interface GameOneShotSoundDescriptor {
  readonly id: string;
  readonly url: string;
  readonly bus: AudioBusId;
  readonly maxInstances?: number;
  readonly volume?: number;
  /** Deterministic pitch variation applied on each trigger (± ratio). */
  readonly pitchVariation?: number;
  readonly spatial?: GameSpatialOptions;
}

/** Listener world transform in the game's left-handed convention (+z forward). */
export interface GameListenerTransform {
  readonly position: Vec3;
  readonly rotationQuaternion: Quat;
}

export interface GameAudioEngine {
  initialize(): Promise<void>;
  /** Returns true when the context became reproducible after the user gesture. */
  unlock(): Promise<boolean>;
  suspend(): Promise<void>;
  resume(): Promise<void>;
  setMasterVolume(volume: number): void;
  getState(): AudioRuntimeState;
  getBus(busId: AudioBusId): GameAudioBus | null;
  createLoopSound(descriptor: GameLoopSoundDescriptor): Promise<GameLoopSound>;
  createOneShotSound(descriptor: GameOneShotSoundDescriptor): Promise<GameOneShotSound>;
  isFormatValid(format: string): boolean;
  setListenerTransform(transform: GameListenerTransform): void;
  /** World-space forward computed from the applied listener transform. */
  get listenerForward(): Vec3;
  get activeSoundCount(): number;
  dispose(): void;
}
