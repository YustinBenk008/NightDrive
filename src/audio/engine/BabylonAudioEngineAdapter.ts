import { CreateAudioEngineAsync, AudioParameterRampShape } from '@babylonjs/core/AudioV2';
import type { AudioEngineV2, AudioBus, StaticSound } from '@babylonjs/core/AudioV2';
import { SoundState } from '@babylonjs/core/AudioV2';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';

import type { AudioBusId } from '@/config/audioConfig';
import type { AudioRuntimeState } from '@/audio/AudioState';
import type {
  GameAudioBus,
  GameAudioEngine,
  GameLoopSound,
  GameOneShotSound,
  GameSpatialOptions,
  GameLoopSoundDescriptor,
  GameOneShotSoundDescriptor,
  GameListenerTransform,
} from '@/audio/engine/GameAudioEngine';
import type { Vec3, Quat } from '@/vehicle/VehicleMath';

/**
 * WebAudio (AudioV2) backend adapter.
 *
 * Babylon's v2 engine does not expose a native mute, so mute is emulated by the
 * bus manager as "effective volume 0". Spatial sources receive a deterministic
 * position; the listener is driven manually from the active camera using the
 * game's left-handed +Z convention (see GameAudioEngine docs).
 */

const RIGHT_HANDED_FORWARD: Vec3 = { x: 0, y: 0, z: -1 };

function mapEngineState(engine: AudioEngineV2): AudioRuntimeState {
  switch (engine.state) {
    case 'running':
      return 'running';
    case 'suspended':
      return 'locked';
    case 'closed':
    case 'interrupted':
      return 'error';
  }
}

class BabylonGameAudioBus implements GameAudioBus {
  private readonly busId: AudioBusId;
  private readonly handle: AudioBus;

  constructor(busId: AudioBusId, handle: AudioBus) {
    this.busId = busId;
    this.handle = handle;
  }

  get id(): AudioBusId {
    return this.busId;
  }

  setVolume(volume: number, smoothingSeconds?: number): void {
    if (smoothingSeconds !== undefined) {
      this.handle.setVolume(volume, {
        duration: smoothingSeconds,
        shape: AudioParameterRampShape.Linear,
      });
    } else {
      this.handle.setVolume(volume);
    }
  }

  get volume(): number {
    return this.handle.volume;
  }

  setMuted(_muted: boolean): void {
    // Mute is emulated by the bus manager (effective volume 0).
  }

  isMuted(): boolean {
    return false;
  }
}

class BabylonGameLoopSound implements GameLoopSound {
  private readonly sound: StaticSound;

  constructor(sound: StaticSound) {
    this.sound = sound;
  }

  play(): void {
    this.sound.play();
  }

  pause(): void {
    this.sound.pause();
  }

  resume(): void {
    this.sound.resume();
  }

  stop(): void {
    this.sound.stop();
  }

  setVolume(volume: number, smoothingSeconds?: number): void {
    if (smoothingSeconds !== undefined) {
      this.sound.setVolume(volume, {
        duration: smoothingSeconds,
        shape: AudioParameterRampShape.Linear,
      });
    } else {
      this.sound.setVolume(volume);
    }
  }

  setPlaybackRate(rate: number): void {
    this.sound.playbackRate = rate;
  }

  setLooping(looping: boolean): void {
    this.sound.loop = looping;
  }

  get isPlaying(): boolean {
    return this.sound.state === SoundState.Started || this.sound.state === SoundState.Starting;
  }

  get state(): string {
    return SoundState[this.sound.state];
  }

  dispose(): void {
    this.sound.dispose();
  }
}

class BabylonGameOneShotSound implements GameOneShotSound {
  private readonly sound: StaticSound;

  constructor(sound: StaticSound) {
    this.sound = sound;
  }

  play(options?: { volume?: number; playbackRate?: number; startOffset?: number }): boolean {
    const instanceCap = this.sound.maxInstances;
    if (Number.isFinite(instanceCap) && this.sound.activeInstancesCount >= instanceCap) {
      return false;
    }
    if (options?.playbackRate !== undefined) {
      this.sound.playbackRate = options.playbackRate;
    }
    this.sound.play({
      volume: options?.volume ?? 1,
      startOffset: options?.startOffset ?? 0,
    });
    return true;
  }

  get activeInstanceCount(): number {
    return this.sound.activeInstancesCount;
  }

  dispose(): void {
    this.sound.dispose();
  }
}

function toSpatialOptions(spatial: GameSpatialOptions): {
  spatialEnabled: boolean;
  spatialPosition: Vector3;
  spatialMinDistance: number;
  spatialMaxDistance: number;
  spatialRolloffFactor: number;
  spatialDistanceModel: 'linear' | 'inverse' | 'exponential';
  spatialPanningEnabled: boolean;
} {
  return {
    spatialEnabled: true,
    spatialPosition: new Vector3(spatial.position.x, spatial.position.y, spatial.position.z),
    spatialMinDistance: spatial.minDistance,
    spatialMaxDistance: spatial.maxDistance,
    spatialRolloffFactor: spatial.rolloffFactor,
    spatialDistanceModel: spatial.distanceModel,
    spatialPanningEnabled: spatial.panningEnabled,
  };
}

const BUS_PARENTS: Partial<Record<AudioBusId, AudioBusId>> = {
  engine: 'master',
  vehicle: 'master',
  environment: 'master',
  narrative: 'master',
  supernatural: 'master',
  music: 'master',
  ui: 'master',
  tires: 'vehicle',
  road: 'vehicle',
  collisions: 'vehicle',
};

export class BabylonAudioEngineAdapter implements GameAudioEngine {
  private engine: AudioEngineV2 | null = null;
  private readonly rawBuses = new Map<AudioBusId, AudioBus>();
  private readonly buses = new Map<AudioBusId, BabylonGameAudioBus>();
  private disposed = false;
  private hasRun = false;
  private listenerQuaternion: Quat = { x: 0, y: 0, z: 0, w: 1 };

  private readonly busesToCreate: readonly AudioBusId[];

  constructor(busesToCreate: readonly AudioBusId[]) {
    this.busesToCreate = busesToCreate;
  }

  async initialize(): Promise<void> {
    if (this.engine) return;

    const engine = await CreateAudioEngineAsync({ disableDefaultUI: true });
    this.engine = engine;

    // Create buses first, then connect the parent-child routing graph
    // (tires/road/collisions -> vehicle -> master -> engine.mainBus) so
    // master and vehicle volume sliders scale every child bus audibly.
    const created = await Promise.all(this.busesToCreate.map((id) => engine.createBusAsync(id)));
    for (let i = 0; i < this.busesToCreate.length; i++) {
      const id = this.busesToCreate[i];
      const bus = created[i];
      if (id !== undefined && bus !== undefined) {
        this.rawBuses.set(id, bus);
        this.buses.set(id, new BabylonGameAudioBus(id, bus));
      }
    }

    for (const [id, bus] of this.rawBuses) {
      const parentId = BUS_PARENTS[id];
      if (!parentId) continue;
      const parentBus = this.rawBuses.get(parentId);
      if (parentBus) {
        bus.outBus = parentBus;
      }
    }
  }

  async unlock(): Promise<boolean> {
    const engine = this.engine;
    if (!engine) return false;
    try {
      await engine.unlockAsync();
    } catch {
      return false;
    }
    if (engine.state === 'running') {
      this.hasRun = true;
      return true;
    }
    return false;
  }

  async suspend(): Promise<void> {
    if (this.engine) await this.engine.pauseAsync();
  }

  async resume(): Promise<void> {
    if (this.engine) await this.engine.resumeAsync();
  }

  setMasterVolume(volume: number): void {
    this.engine?.setVolume(volume);
  }

  getState(): AudioRuntimeState {
    if (this.disposed) return 'disposed';
    if (!this.engine) return 'uninitialized';
    const state = mapEngineState(this.engine);
    if (state === 'locked' && this.hasRun) return 'suspended';
    return state;
  }

  getBus(busId: AudioBusId): GameAudioBus | null {
    return this.buses.get(busId) ?? null;
  }

  async createLoopSound(descriptor: GameLoopSoundDescriptor): Promise<GameLoopSound> {
    const engine = this.engine;
    if (!engine) throw new Error('Audio engine not initialized');
    const outBus = this.rawBuses.get(descriptor.bus);
    const sound = await engine.createSoundAsync(descriptor.id, descriptor.url, {
      autoplay: false,
      loop: descriptor.loop ?? true,
      maxInstances: 1,
      volume: descriptor.volume ?? 0,
      ...(outBus ? { outBus } : {}),
      ...(descriptor.spatial ? toSpatialOptions(descriptor.spatial) : {}),
    });
    return new BabylonGameLoopSound(sound);
  }

  async createOneShotSound(descriptor: GameOneShotSoundDescriptor): Promise<GameOneShotSound> {
    const engine = this.engine;
    if (!engine) throw new Error('Audio engine not initialized');
    const outBus = this.rawBuses.get(descriptor.bus);
    const sound = await engine.createSoundAsync(descriptor.id, descriptor.url, {
      autoplay: false,
      loop: false,
      maxInstances: descriptor.maxInstances ?? 1,
      volume: descriptor.volume ?? 1,
      ...(outBus ? { outBus } : {}),
      ...(descriptor.spatial ? toSpatialOptions(descriptor.spatial) : {}),
    });
    return new BabylonGameOneShotSound(sound);
  }

  isFormatValid(format: string): boolean {
    return this.engine?.isFormatValid(format) ?? false;
  }

  setListenerTransform(transform: GameListenerTransform): void {
    const engine = this.engine;
    if (!engine) return;
    this.listenerQuaternion = transform.rotationQuaternion;
    engine.listener.position.copyFromFloats(
      transform.position.x,
      transform.position.y,
      transform.position.z,
    );
    engine.listener.rotationQuaternion.copyFromFloats(
      transform.rotationQuaternion.x,
      transform.rotationQuaternion.y,
      transform.rotationQuaternion.z,
      transform.rotationQuaternion.w,
    );
  }

  /** Computes the world-space forward as the backend does: R · (0,0,-1). */
  get listenerForward(): Vec3 {
    return applyQuaternion(RIGHT_HANDED_FORWARD, this.listenerQuaternion);
  }

  get activeSoundCount(): number {
    return this.engine?.sounds.length ?? 0;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.buses.clear();
    this.rawBuses.clear();
    this.engine?.dispose();
    this.engine = null;
  }
}

function applyQuaternion(vector: Vec3, q: Quat): Vec3 {
  const { x, y, z, w } = q;
  const tx = 2 * (y * vector.z - z * vector.y);
  const ty = 2 * (z * vector.x - x * vector.z);
  const tz = 2 * (x * vector.y - y * vector.x);
  return {
    x: vector.x + w * tx + y * tz - z * ty,
    y: vector.y + w * ty + z * tx - x * tz,
    z: vector.z + w * tz + x * ty - y * tx,
  };
}
