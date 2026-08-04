import type { AudioBusId, SubtitleConfig } from '@/config/audioConfig';
import { clampVolume, defaultBusVolume } from '@/config/audioConfig';

export interface AudioSettingsListener {
  (): void;
}

/**
 * Runtime user-audio settings holder.
 *
 * This is the single source of truth for values the player can change at
 * runtime (bus volumes, mutes, subtitle appearance). It is pure state: it
 * does not touch any engine. Applying the values to the real audio graph is
 * `AudioSettingsController`'s job, which also bridges this to a future
 * LocalStorage-backed persistence layer.
 */
export class AudioConfig {
  private volumes: Record<AudioBusId, number>;
  private muted: Record<AudioBusId, boolean>;
  private masterMuted = false;
  private subtitle: SubtitleConfig;
  private listeners = new Set<AudioSettingsListener>();

  constructor(initial: {
    volumes?: Partial<Record<AudioBusId, number>>;
    subtitle?: SubtitleConfig;
  }) {
    this.volumes = {
      master: defaultBusVolume('master'),
      engine: defaultBusVolume('engine'),
      vehicle: defaultBusVolume('vehicle'),
      tires: defaultBusVolume('tires'),
      road: defaultBusVolume('road'),
      collisions: defaultBusVolume('collisions'),
      environment: defaultBusVolume('environment'),
      narrative: defaultBusVolume('narrative'),
      supernatural: defaultBusVolume('supernatural'),
      music: defaultBusVolume('music'),
      ui: defaultBusVolume('ui'),
    };
    this.muted = {
      master: false,
      engine: false,
      vehicle: false,
      tires: false,
      road: false,
      collisions: false,
      environment: false,
      narrative: false,
      supernatural: false,
      music: false,
      ui: false,
    };
    if (initial.volumes) {
      for (const key of Object.keys(initial.volumes) as AudioBusId[]) {
        this.volumes[key] = clampVolume(initial.volumes[key] ?? this.volumes[key]);
      }
    }
    this.subtitle = { ...(initial.subtitle ?? defaultSubtitleState()) };
  }

  subscribe(listener: AudioSettingsListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getBusVolume(busId: AudioBusId): number {
    return this.volumes[busId];
  }

  setBusVolume(busId: AudioBusId, value: number): void {
    const clamped = clampVolume(value);
    if (clamped === this.volumes[busId]) return;
    this.volumes[busId] = clamped;
    this.emit();
  }

  isMuted(busId: AudioBusId): boolean {
    return this.muted[busId];
  }

  setMuted(busId: AudioBusId, muted: boolean): void {
    if (this.muted[busId] === muted) return;
    this.muted[busId] = muted;
    this.emit();
  }

  toggleMuted(busId: AudioBusId): void {
    this.setMuted(busId, !this.muted[busId]);
  }

  isMasterMuted(): boolean {
    return this.masterMuted;
  }

  setMasterMuted(muted: boolean): void {
    if (this.masterMuted === muted) return;
    this.masterMuted = muted;
    this.emit();
  }

  toggleMasterMuted(): void {
    this.setMasterMuted(!this.masterMuted);
  }

  getSubtitleConfig(): SubtitleConfig {
    return { ...this.subtitle };
  }

  setSubtitleConfig(patch: Partial<SubtitleConfig>): void {
    const next = { ...this.subtitle, ...patch };
    next.sizeScale = clampRange(next.sizeScale, 0.5, 2);
    next.backgroundOpacity = clampVolume(next.backgroundOpacity);
    next.textOpacity = clampVolume(next.textOpacity);
    if (!Number.isFinite(next.maxWidthPx) || next.maxWidthPx <= 0) next.maxWidthPx = 900;
    this.subtitle = next;
    this.emit();
  }

  /** Effective volume of a bus after its mute flag (logical combination). */
  getEffectiveVolume(busId: AudioBusId): number {
    const muted = this.masterMuted || this.muted[busId];
    return muted ? 0 : clampVolume(this.volumes[busId]);
  }

  /** Snapshot for views: each bus volume + mute state. */
  getBusSnapshot(): Record<AudioBusId, { volume: number; muted: boolean }> {
    const snapshot = {} as Record<AudioBusId, { volume: number; muted: boolean }>;
    for (const busId of Object.keys(this.volumes) as AudioBusId[]) {
      snapshot[busId] = { volume: this.volumes[busId], muted: this.muted[busId] };
    }
    return snapshot;
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }
}

function defaultSubtitleState(): SubtitleConfig {
  return {
    enabled: true,
    sizeScale: 1,
    backgroundOpacity: 0.55,
    speakerEnabled: true,
    maxWidthPx: 900,
    textOpacity: 0.95,
  };
}

function clampRange(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(Math.max(value, min), max);
}
