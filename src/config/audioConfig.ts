/**
 * Centralized audio tuning and resource declarations.
 *
 * Everything the Phase 5 audio system tunes lives here so thresholds and
 * gains are not scattered across controllers. All values are plain data;
 * runtime mutability is handled by `src/audio/AudioConfig.ts`.
 */

/** Category bus identifiers. Order matters only for documentation. */
export type AudioBusId =
  | 'master'
  | 'engine'
  | 'vehicle'
  | 'tires'
  | 'road'
  | 'collisions'
  | 'environment'
  | 'narrative'
  | 'supernatural'
  | 'music'
  | 'ui';

/** Static audio configuration applied at boot. */
export interface AudioConfig {
  readonly enabled: boolean;
  readonly masterVolume: number;
  readonly engineVolume: number;
  readonly vehicleVolume: number;
  readonly environmentVolume: number;
  readonly narrativeVolume: number;
  readonly supernaturalVolume: number;
  readonly musicVolume: number;
  readonly uiVolume: number;
  readonly spatialAudioEnabled: boolean;
  readonly suspendWhenHidden: boolean;
}

/** Per-engine-layer crossfade window (normalized RPM space). */
export interface EngineAudioLayerConfig {
  readonly id: 'idle' | 'low' | 'mid' | 'high' | 'load';
  readonly minNormalizedRpm: number;
  readonly peakNormalizedRpm: number;
  readonly maxNormalizedRpm: number;
  readonly minPlaybackRate: number;
  readonly maxPlaybackRate: number;
  /** Contribution ceiling of the layer inside the engine bus (0..1). */
  readonly volume: number;
}

/** Estimated-RPM curve for the provisional powertrain-to-audio adapter. */
export interface EngineAudioConfig {
  readonly idleRpm: number;
  readonly maxRpm: number;
  /** RPM reached at full throttle once `maxRpmSpeed` is exceeded. */
  readonly maxRpmAtSpeed: number;
  /** Speed (m/s) at which the speed-driven RPM term saturates. */
  readonly maxRpmSpeed: number;
  /** RPM added per unit of throttle while moving (kick when accelerating). */
  readonly throttleRpmGain: number;
  /** RPM bump applied to throttle while stopped (revving at idle). */
  readonly idleThrottleRpm: number;
  /** Reversing is limited to idle + throttle * reverseRpmGain. */
  readonly reverseRpmGain: number;
  readonly layers: readonly EngineAudioLayerConfig[];
}

export interface RoadNoiseConfig {
  readonly minSpeedMps: number;
  readonly maxSpeedMps: number;
  readonly maxVolume: number;
  /** Multiplier applied to the volume when fewer wheels touch the ground. */
  readonly airborneMultiplier: number;
}

export interface WindAudioConfig {
  readonly startSpeedMps: number;
  readonly fullSpeedMps: number;
  readonly maxVolume: number;
  readonly driverGain: number;
  readonly chaseGain: number;
}

export interface TireAudioConfig {
  /** Below this horizontal speed no screech is emitted. */
  readonly minSpeedMps: number;
  /** Lateral slip (m/s) where screech starts fading in. */
  readonly slipStart: number;
  /** Lateral slip (m/s) where screech reaches maximum. */
  readonly slipFull: number;
  readonly maxVolume: number;
  /** Extra volume added while the handbrake is held. */
  readonly handbrakeBoost: number;
}

export interface CollisionAudioConfig {
  /** Minimum deceleration (m/s²) caused by an impact to register a hit. */
  readonly minDeceleration: number;
  /** Deceleration (m/s²) that maps to full impact intensity. */
  readonly maxDeceleration: number;
  /** Seconds between two impact triggers from the same collision. */
  readonly cooldownSeconds: number;
  /** Maximum simultaneous impact instances. */
  readonly maxSimultaneous: number;
  /** Pitch randomization range (± ratio, deterministic selection). */
  readonly pitchVariation: number;
}

export interface AmbientAudioConfig {
  readonly volume: number;
  /** Seconds to fade the ambient layer in after unlock. */
  readonly fadeInSeconds: number;
}

export interface SpatialSourceConfig {
  readonly enabled: boolean;
  readonly bus: AudioBusId;
  readonly position: { x: number; y: number; z: number };
  readonly minDistance: number;
  readonly maxDistance: number;
  readonly rolloffFactor: number;
  readonly volume: number;
  readonly distanceModel: 'linear' | 'inverse' | 'exponential';
  readonly panningEnabled: boolean;
}

export interface SubtitleConfig {
  readonly enabled: boolean;
  readonly sizeScale: number;
  readonly backgroundOpacity: number;
  readonly speakerEnabled: boolean;
  readonly maxWidthPx: number;
  /** 0..1 text opacity. */
  readonly textOpacity: number;
}

export interface AudioResources {
  readonly engineIdle: string;
  readonly engineLow: string;
  readonly engineMid: string;
  readonly engineHigh: string;
  readonly engineLoad: string;
  readonly road: string;
  readonly wind: string;
  readonly tireScreech: string;
  readonly collisionPrimary: string;
  readonly collisionSecondary: string;
  readonly ambient: string;
  readonly spatialHum: string;
}

export interface AudioConfigBundle {
  readonly audio: AudioConfig;
  readonly engine: EngineAudioConfig;
  readonly road: RoadNoiseConfig;
  readonly wind: WindAudioConfig;
  readonly tire: TireAudioConfig;
  readonly collision: CollisionAudioConfig;
  readonly ambient: AmbientAudioConfig;
  readonly spatial: SpatialSourceConfig;
  readonly subtitle: SubtitleConfig;
  readonly resources: AudioResources;
}

export const ENGINE_AUDIO_LAYERS: readonly EngineAudioLayerConfig[] = [
  {
    id: 'idle',
    minNormalizedRpm: 0,
    peakNormalizedRpm: 0.12,
    maxNormalizedRpm: 0.3,
    minPlaybackRate: 0.9,
    maxPlaybackRate: 1.1,
    volume: 0.9,
  },
  {
    id: 'low',
    minNormalizedRpm: 0.1,
    peakNormalizedRpm: 0.3,
    maxNormalizedRpm: 0.55,
    minPlaybackRate: 0.95,
    maxPlaybackRate: 1.25,
    volume: 1.0,
  },
  {
    id: 'mid',
    minNormalizedRpm: 0.3,
    peakNormalizedRpm: 0.55,
    maxNormalizedRpm: 0.8,
    minPlaybackRate: 1.0,
    maxPlaybackRate: 1.5,
    volume: 0.95,
  },
  {
    id: 'high',
    minNormalizedRpm: 0.6,
    peakNormalizedRpm: 0.85,
    maxNormalizedRpm: 1.0,
    minPlaybackRate: 1.1,
    maxPlaybackRate: 1.8,
    volume: 0.9,
  },
  {
    id: 'load',
    minNormalizedRpm: 0.45,
    peakNormalizedRpm: 0.9,
    maxNormalizedRpm: 1.0,
    minPlaybackRate: 0.8,
    maxPlaybackRate: 1.2,
    volume: 0.55,
  },
] as const;

export const defaultAudioConfig: AudioConfigBundle = {
  audio: {
    enabled: true,
    masterVolume: 0.8,
    engineVolume: 1.0,
    vehicleVolume: 0.9,
    environmentVolume: 0.7,
    narrativeVolume: 0.9,
    supernaturalVolume: 0.8,
    musicVolume: 0.7,
    uiVolume: 0.8,
    spatialAudioEnabled: true,
    suspendWhenHidden: true,
  },
  engine: {
    idleRpm: 850,
    maxRpm: 7000,
    maxRpmAtSpeed: 6000,
    maxRpmSpeed: 50,
    throttleRpmGain: 1200,
    idleThrottleRpm: 900,
    reverseRpmGain: 1200,
    layers: ENGINE_AUDIO_LAYERS,
  },
  road: {
    minSpeedMps: 1.5,
    maxSpeedMps: 40,
    maxVolume: 0.5,
    airborneMultiplier: 0.25,
  },
  wind: {
    startSpeedMps: 8,
    fullSpeedMps: 45,
    maxVolume: 0.4,
    driverGain: 0.5,
    chaseGain: 1.0,
  },
  tire: {
    minSpeedMps: 2,
    slipStart: 3,
    slipFull: 9,
    maxVolume: 0.55,
    handbrakeBoost: 0.25,
  },
  collision: {
    minDeceleration: 12,
    maxDeceleration: 60,
    cooldownSeconds: 0.5,
    maxSimultaneous: 3,
    pitchVariation: 0.12,
  },
  ambient: {
    volume: 0.3,
    fadeInSeconds: 2,
  },
  spatial: {
    enabled: true,
    bus: 'environment',
    position: { x: 9.5, y: 4, z: 40 },
    minDistance: 3,
    maxDistance: 90,
    rolloffFactor: 1.2,
    volume: 0.28,
    distanceModel: 'linear',
    panningEnabled: true,
  },
  subtitle: {
    enabled: true,
    sizeScale: 1,
    backgroundOpacity: 0.55,
    speakerEnabled: true,
    maxWidthPx: 900,
    textOpacity: 0.95,
  },
  resources: {
    engineIdle: '/audio/vehicle/engine-idle.wav',
    engineLow: '/audio/vehicle/engine-low.wav',
    engineMid: '/audio/vehicle/engine-mid.wav',
    engineHigh: '/audio/vehicle/engine-high.wav',
    engineLoad: '/audio/vehicle/engine-load.wav',
    road: '/audio/vehicle/road-loop.wav',
    wind: '/audio/vehicle/wind-loop.wav',
    tireScreech: '/audio/vehicle/tire-screech.wav',
    collisionPrimary: '/audio/vehicle/collision-1.wav',
    collisionSecondary: '/audio/vehicle/collision-2.wav',
    ambient: '/audio/environment/night-ambience.wav',
    spatialHum: '/audio/environment/powerline-hum.wav',
  },
};

const BUS_DEFAULTS: Record<AudioBusId, number> = {
  master: defaultAudioConfig.audio.masterVolume,
  engine: defaultAudioConfig.audio.engineVolume,
  vehicle: defaultAudioConfig.audio.vehicleVolume,
  tires: 1,
  road: 1,
  collisions: 1,
  environment: defaultAudioConfig.audio.environmentVolume,
  narrative: defaultAudioConfig.audio.narrativeVolume,
  supernatural: defaultAudioConfig.audio.supernaturalVolume,
  music: defaultAudioConfig.audio.musicVolume,
  ui: defaultAudioConfig.audio.uiVolume,
};

/** Default (pre-mute) volume for every logical bus. */
export function defaultBusVolume(busId: AudioBusId): number {
  return BUS_DEFAULTS[busId];
}

export function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(Math.max(value, 0), 1);
}

/** Effective gain for a bus after applying its mute flag. */
export function effectiveBusVolume(volume: number, muted: boolean): number {
  return muted ? 0 : clampVolume(volume);
}

export function validateAudioConfig(config: AudioConfigBundle): void {
  if (!Number.isFinite(config.audio.masterVolume) || config.audio.masterVolume < 0) {
    throw new Error('masterVolume must be a non-negative finite number');
  }
  if (config.engine.idleRpm >= config.engine.maxRpm) {
    throw new Error('engine.idleRpm must be below engine.maxRpm');
  }
  if (config.engine.layers.length < 3) {
    throw new Error('engine requires at least idle/low/high layers');
  }
  if (config.collision.maxSimultaneous < 1) {
    throw new Error('collision.maxSimultaneous must be >= 1');
  }
  for (const layer of config.engine.layers) {
    if (!(
      layer.minNormalizedRpm <= layer.peakNormalizedRpm &&
      layer.peakNormalizedRpm <= layer.maxNormalizedRpm
    )) {
      throw new Error(`engine layer ${layer.id} must satisfy min <= peak <= max`);
    }
    if (layer.maxPlaybackRate < layer.minPlaybackRate) {
      throw new Error(`engine layer ${layer.id} playback rate range is inverted`);
    }
  }
}
