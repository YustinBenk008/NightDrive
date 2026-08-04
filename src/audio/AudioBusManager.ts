import type { AudioBusId } from '@/config/audioConfig';
import { effectiveBusVolume } from '@/config/audioConfig';
import type { GameAudioBus } from '@/audio/engine/GameAudioEngine';

/** Logical bus → real engine bus wiring, plus per-bus state. */
export interface AudioBusHandle {
  readonly id: AudioBusId;
  readonly bus: GameAudioBus;
  volume: number;
  muted: boolean;
}

export interface AudioBusManagerSnapshot {
  readonly [busId: string]: { volume: number; muted: boolean; effective: number };
}

/**
 * Maps the logical category hierarchy to real engine buses and tracks each
 * bus's volume + mute state. It relies on the backend's real gain graph for
 * the actual mixing; mute is emulated as "remember last volume, set 0" because
 * the WebAudio backend has no native mute flag.
 */
export class AudioBusManager {
  private readonly handles = new Map<AudioBusId, AudioBusHandle>();
  private masterMuted = false;

  constructor(
    buses: ReadonlyArray<GameAudioBus>,
    defaults: Partial<Record<AudioBusId, number>> = {},
  ) {
    for (const bus of buses) {
      this.handles.set(bus.id, {
        id: bus.id,
        bus,
        volume: defaults[bus.id] ?? bus.volume,
        muted: false,
      });
    }
  }

  has(id: AudioBusId): boolean {
    return this.handles.has(id);
  }

  /** Global mute that silences every bus while remembering per-bus volumes. */
  setMasterMuted(muted: boolean): void {
    this.masterMuted = muted;
    for (const handle of this.handles.values()) {
      handle.bus.setVolume(effectiveBusVolume(handle.volume, handle.muted || this.masterMuted));
    }
  }

  isMasterMuted(): boolean {
    return this.masterMuted;
  }

  setVolume(id: AudioBusId, volume: number, smoothingSeconds?: number): void {
    const handle = this.handles.get(id);
    if (!handle) return;
    const safe = Number.isFinite(volume) ? Math.min(Math.max(volume, 0), 1) : 0;
    handle.volume = safe;
    handle.bus.setVolume(
      effectiveBusVolume(safe, handle.muted || this.masterMuted),
      smoothingSeconds,
    );
  }

  setMuted(id: AudioBusId, muted: boolean): void {
    const handle = this.handles.get(id);
    if (!handle) return;
    handle.muted = muted;
    handle.bus.setVolume(effectiveBusVolume(handle.volume, handle.muted || this.masterMuted));
    handle.bus.setMuted(muted);
  }

  isMuted(id: AudioBusId): boolean {
    return this.handles.get(id)?.muted ?? false;
  }

  getVolume(id: AudioBusId): number {
    return this.handles.get(id)?.volume ?? 0;
  }

  getEffectiveVolume(id: AudioBusId): number {
    const handle = this.handles.get(id);
    if (!handle) return 0;
    return effectiveBusVolume(handle.volume, handle.muted || this.masterMuted);
  }

  getSnapshot(): AudioBusManagerSnapshot {
    const snapshot: Record<string, { volume: number; muted: boolean; effective: number }> = {};
    for (const handle of this.handles.values()) {
      snapshot[handle.id] = {
        volume: handle.volume,
        muted: handle.muted,
        effective: effectiveBusVolume(handle.volume, handle.muted || this.masterMuted),
      };
    }
    return snapshot;
  }

  resetToDefaults(defaults: Partial<Record<AudioBusId, number>>): void {
    for (const handle of this.handles.values()) {
      const fallback = defaults[handle.id];
      if (fallback !== undefined) this.setVolume(handle.id, fallback);
    }
  }

  dispose(): void {
    this.handles.clear();
  }
}
