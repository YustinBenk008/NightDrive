import type { CollisionAudioConfig } from '@/config/audioConfig';
import type { GameOneShotSound } from '@/audio/engine/GameAudioEngine';
import type { AudioAssetLoader } from '@/audio/AudioAssetLoader';
import type { Vec3 } from '@/vehicle/VehicleMath';

export interface CollisionImpactSample {
  readonly previousVelocity: Vec3;
  readonly currentVelocity: Vec3;
  readonly dt: number;
  readonly braking: boolean;
  readonly grounded: boolean;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(Math.max(value, 0), 1);
}

/**
 * Estimates impact intensity from a frame's velocity change.
 *
 * The current physics layer does not expose collision impulses, so this uses
 * a well-known proxy: how quickly the horizontal speed collapses. User
 * braking is excluded so intentional stops do not trigger impacts. The value
 * is an APPROXIMATION for audio only.
 */
export function detectImpactIntensity(
  sample: CollisionImpactSample,
  config: CollisionAudioConfig,
): number {
  if (!sample.grounded) return 0;
  if (!Number.isFinite(sample.dt) || sample.dt <= 0) return 0;

  const horizontalSpeed = (v: Vec3): number => Math.hypot(v.x, v.z);
  const prev = horizontalSpeed(sample.previousVelocity);
  const curr = horizontalSpeed(sample.currentVelocity);
  const deceleration = (prev - curr) / sample.dt;
  const brakingCredit = sample.braking ? config.minDeceleration : 0;
  const excess = deceleration - brakingCredit - config.minDeceleration;
  if (excess <= 0) return 0;
  return clamp01(excess / Math.max(config.maxDeceleration - config.minDeceleration, 1e-6));
}

export interface CollisionAudioControllerSnapshot {
  readonly lastImpactTime: number;
  readonly lastImpactIntensity: number;
  readonly totalImpacts: number;
  readonly cooldownActive: boolean;
}

/**
 * Plays short impact bursts for significant collisions with a cooldown,
 * a cap on simultaneous instances, deterministic pitch variation, and a
 * guard against re-triggering while the car slides along a wall.
 */
export class CollisionAudioController {
  private readonly config: CollisionAudioConfig;
  private sounds: GameOneShotSound[] = [];
  private lastImpactTime = -Infinity;
  private lastImpactIntensity = 0;
  private totalImpacts = 0;
  private cooldownActive = false;
  private elapsed = 0;

  constructor(config: CollisionAudioConfig) {
    this.config = config;
  }

  async initialize(loader: AudioAssetLoader, urls: readonly string[]): Promise<void> {
    const loaded = await Promise.all(
      urls.map((url, index) =>
        loader.loadOneShot({
          id: `collision-${index + 1}`,
          url,
          bus: 'collisions',
          maxInstances: this.config.maxSimultaneous,
          volume: 1,
          pitchVariation: this.config.pitchVariation,
        }),
      ),
    );
    this.sounds = loaded.filter((sound): sound is GameOneShotSound => sound !== null);
  }

  get hasSounds(): boolean {
    return this.sounds.length > 0;
  }

  /** Registers a raw impact intensity [0..1] and plays if it qualifies. */
  registerImpact(intensity: number): boolean {
    if (intensity <= 0) return false;
    const sinceLast = this.elapsed - this.lastImpactTime;
    if (sinceLast < this.config.cooldownSeconds) {
      this.cooldownActive = true;
      return false;
    }

    const totalActive = this.sounds.reduce((n, s) => n + s.activeInstanceCount, 0);
    if (totalActive >= this.config.maxSimultaneous) return false;

    const index = this.sounds.length > 0 ? this.totalImpacts % this.sounds.length : 0;
    const sound = this.sounds[index];
    if (!sound) return false;

    const pitchBase = 1 - this.config.pitchVariation;
    const pitch = pitchBase + (this.totalImpacts % 2) * 2 * this.config.pitchVariation;

    sound.play({ volume: Math.min(intensity * 1.2, 1), playbackRate: pitch });
    this.lastImpactTime = this.elapsed;
    this.lastImpactIntensity = intensity;
    this.totalImpacts++;
    return true;
  }

  /** Frame update; consumes the velocity telemetry and derives impacts. */
  update(sample: CollisionImpactSample): number {
    const intensity = detectImpactIntensity(sample, this.config);
    if (intensity > 0) {
      this.registerImpact(intensity);
    }
    if (this.elapsed - this.lastImpactTime >= this.config.cooldownSeconds) {
      this.cooldownActive = false;
    }
    return intensity;
  }

  advanceTime(seconds: number): void {
    this.elapsed += Number.isFinite(seconds) ? seconds : 0;
  }

  getSnapshot(): CollisionAudioControllerSnapshot {
    return {
      lastImpactTime: this.lastImpactTime,
      lastImpactIntensity: this.lastImpactIntensity,
      totalImpacts: this.totalImpacts,
      cooldownActive: this.cooldownActive,
    };
  }

  dispose(): void {
    for (const sound of this.sounds) sound.dispose();
    this.sounds = [];
  }
}
