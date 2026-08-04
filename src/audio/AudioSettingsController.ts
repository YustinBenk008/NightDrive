import type { AudioConfig } from '@/audio/AudioConfig';
import type { AudioBusManager } from '@/audio/AudioBusManager';
import type { AudioBusId } from '@/config/audioConfig';

export interface AudioSettingsControllerSnapshot {
  readonly busVolumes: Record<AudioBusId, number>;
  readonly busMuted: Record<AudioBusId, boolean>;
  readonly masterMuted: boolean;
}

/**
 * Bridges runtime audio settings (AudioConfig) to the real gain graph
 * (AudioBusManager). Changes flow in two directions:
 *
 *  - settings → engine: subscribed to AudioConfig and applied to buses;
 *  - external control (e.g. the `M` mute hotkey) → settings: forwarded so the
 *    UI state stays consistent with the audio graph.
 */
export class AudioSettingsController {
  private readonly config: AudioConfig;
  private readonly busManager: AudioBusManager;
  private readonly unsubscribe: () => void;

  constructor(config: AudioConfig, busManager: AudioBusManager) {
    this.config = config;
    this.busManager = busManager;
    this.unsubscribe = config.subscribe(() => this.apply());
    this.apply();
  }

  /** Applies the full current settings to the audio graph. */
  apply(): void {
    this.busManager.setMasterMuted(this.config.isMasterMuted());
    for (const busId of Object.keys(this.config.getBusSnapshot()) as AudioBusId[]) {
      this.busManager.setVolume(busId, this.config.getBusVolume(busId));
      this.busManager.setMuted(busId, this.config.isMuted(busId));
    }
  }

  /** Toggles the master mute. Returns the new state. */
  toggleMasterMute(): boolean {
    this.config.toggleMasterMuted();
    return this.config.isMasterMuted();
  }

  isMasterMuted(): boolean {
    return this.config.isMasterMuted();
  }

  getSnapshot(): AudioSettingsControllerSnapshot {
    const snapshot = this.config.getBusSnapshot();
    const busVolumes = {} as Record<AudioBusId, number>;
    const busMuted = {} as Record<AudioBusId, boolean>;
    for (const busId of Object.keys(snapshot) as AudioBusId[]) {
      busVolumes[busId] = snapshot[busId].volume;
      busMuted[busId] = snapshot[busId].muted;
    }
    return {
      busVolumes,
      busMuted,
      masterMuted: this.config.isMasterMuted(),
    };
  }

  dispose(): void {
    this.unsubscribe();
  }
}
