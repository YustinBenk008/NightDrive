import type {
  GameAudioEngine,
  GameAudioBus,
  GameListenerTransform,
  GameLoopSound,
  GameLoopSoundDescriptor,
  GameOneShotSound,
  GameOneShotSoundDescriptor,
} from '@/audio/engine/GameAudioEngine';
import type { AudioBusId } from '@/config/audioConfig';
import type { AudioRuntimeState } from '@/audio/AudioState';
import type { Vec3, Quat } from '@/vehicle/VehicleMath';

export class FakeAudioBus implements GameAudioBus {
  readonly id: AudioBusId;
  volume = 0;
  muted = false;
  setVolumeCalls: Array<{ volume: number; smoothing: number | undefined }> = [];

  constructor(id: AudioBusId) {
    this.id = id;
  }

  setVolume(volume: number, smoothingSeconds?: number): void {
    this.volume = volume;
    this.setVolumeCalls.push({ volume, smoothing: smoothingSeconds });
  }

  get volumeValue(): number {
    return this.volume;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  isMuted(): boolean {
    return this.muted;
  }
}

export class FakeLoopSound implements GameLoopSound {
  playing = false;
  paused = false;
  volume = 0;
  playbackRate = 1;
  looping = false;
  disposeCount = 0;

  play(): void {
    this.playing = true;
    this.paused = false;
  }

  pause(): void {
    this.paused = true;
    this.playing = false;
  }

  resume(): void {
    this.playing = true;
    this.paused = false;
  }

  stop(): void {
    this.playing = false;
    this.paused = false;
  }

  setVolume(volume: number, _smoothingSeconds?: number): void {
    this.volume = volume;
  }

  setPlaybackRate(rate: number): void {
    this.playbackRate = rate;
  }

  setLooping(looping: boolean): void {
    this.looping = looping;
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  get state(): string {
    return this.playing ? 'running' : 'stopped';
  }

  dispose(): void {
    this.disposeCount++;
    this.playing = false;
  }
}

export class FakeOneShotSound implements GameOneShotSound {
  active = 0;
  playCalls: Array<{
    volume: number | undefined;
    playbackRate: number | undefined;
    startOffset: number | undefined;
  }> = [];
  failNextPlay = false;
  disposeCount = 0;

  play(options?: { volume?: number; playbackRate?: number; startOffset?: number }): boolean {
    if (this.failNextPlay) {
      this.failNextPlay = false;
      return false;
    }
    this.playCalls.push({
      volume: options?.volume,
      playbackRate: options?.playbackRate,
      startOffset: options?.startOffset,
    });
    this.active++;
    return true;
  }

  get activeInstanceCount(): number {
    return this.active;
  }

  dispose(): void {
    this.disposeCount++;
    this.active = 0;
  }
}

/** Rotates a vector by a quaternion (q · v · q⁻¹), as Babylon does. */
export function applyQuaternion(q: Quat, v: Vec3): Vec3 {
  const qx = q.x;
  const qy = q.y;
  const qz = q.z;
  const qw = q.w;
  const ix = qw * v.x + qy * v.z - qz * v.y;
  const iy = qw * v.y + qz * v.x - qx * v.z;
  const iz = qw * v.z + qx * v.y - qy * v.x;
  const iw = -qx * v.x - qy * v.y - qz * v.z;
  return {
    x: ix * qw + iw * -qx + iy * -qz - iz * -qy,
    y: iy * qw + iw * -qy + iz * -qx - ix * -qz,
    z: iz * qw + iw * -qz + ix * -qy - iy * -qx,
  };
}

export class FakeAudioEngine implements GameAudioEngine {
  state: AudioRuntimeState = 'uninitialized';
  unlockResult = true;
  suspendCount = 0;
  resumeCount = 0;
  masterVolume = 0;
  buses = new Map<AudioBusId, FakeAudioBus>();
  loopSounds = new Map<string, FakeLoopSound>();
  oneShotSounds = new Map<string, FakeOneShotSound>();
  loopNullIds = new Set<string>();
  oneShotNullIds = new Set<string>();
  createLoopFail = false;
  createOneShotFail = false;
  supportedFormats = new Set(['wav', 'mp3']);
  private listenerTransform: GameListenerTransform | null = null;

  initialize(): Promise<void> {
    this.state = 'locked';
    return Promise.resolve();
  }

  unlock(): Promise<boolean> {
    if (this.unlockResult) this.state = 'running';
    return Promise.resolve(this.unlockResult);
  }

  suspend(): Promise<void> {
    this.suspendCount++;
    this.state = 'suspended';
    return Promise.resolve();
  }

  resume(): Promise<void> {
    this.resumeCount++;
    this.state = 'running';
    return Promise.resolve();
  }

  setMasterVolume(volume: number): void {
    this.masterVolume = volume;
  }

  getState(): AudioRuntimeState {
    return this.state;
  }

  getBus(busId: AudioBusId): GameAudioBus | null {
    return this.buses.get(busId) ?? null;
  }

  createLoopSound(descriptor: GameLoopSoundDescriptor): Promise<GameLoopSound> {
    if (this.createLoopFail) return Promise.reject(new Error('loop failed'));
    if (this.loopNullIds.has(descriptor.id)) return Promise.reject(new Error('missing asset'));
    const sound = new FakeLoopSound();
    sound.setLooping(descriptor.loop ?? false);
    sound.setVolume(descriptor.volume ?? 0);
    sound.setPlaybackRate(descriptor.playbackRate ?? 1);
    this.loopSounds.set(descriptor.id, sound);
    return Promise.resolve(sound);
  }

  createOneShotSound(descriptor: GameOneShotSoundDescriptor): Promise<GameOneShotSound> {
    if (this.createOneShotFail) return Promise.reject(new Error('one-shot failed'));
    if (this.oneShotNullIds.has(descriptor.id)) return Promise.reject(new Error('missing asset'));
    const sound = new FakeOneShotSound();
    this.oneShotSounds.set(descriptor.id, sound);
    return Promise.resolve(sound);
  }

  isFormatValid(format: string): boolean {
    return this.supportedFormats.has(format);
  }

  setListenerTransform(transform: GameListenerTransform): void {
    this.listenerTransform = transform;
  }

  get lastListenerTransform(): GameListenerTransform | null {
    return this.listenerTransform;
  }

  get listenerForward(): Vec3 {
    if (!this.listenerTransform) return { x: 0, y: 0, z: 1 };
    // Mirrors spatialWebAudioListener: forward = R · (0,0,−1).
    return applyQuaternion(this.listenerTransform.rotationQuaternion, { x: 0, y: 0, z: -1 });
  }

  get activeSoundCount(): number {
    return this.loopSounds.size + this.oneShotSounds.size;
  }

  dispose(): void {
    this.state = 'disposed';
    this.buses.clear();
    this.loopSounds.clear();
    this.oneShotSounds.clear();
  }
}
