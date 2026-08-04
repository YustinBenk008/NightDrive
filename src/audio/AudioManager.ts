import type { AudioConfigBundle } from '@/config/audioConfig';
import { validateAudioConfig, defaultBusVolume } from '@/config/audioConfig';
import type { AudioBusId } from '@/config/audioConfig';
import type { CameraMode } from '@/camera/CameraMode';
import type { CameraInputState } from '@/camera/CameraInputState';
import type { Vec3, Quat } from '@/vehicle/VehicleMath';
import type { VehicleAudioTelemetry } from '@/audio/vehicle/VehicleAudioController';
import type { AudioRuntimeState } from '@/audio/AudioState';
import { AudioConfig } from '@/audio/AudioConfig';
import { BabylonAudioEngineAdapter } from '@/audio/engine/BabylonAudioEngineAdapter';
import type { GameAudioEngine, GameAudioBus } from '@/audio/engine/GameAudioEngine';
import { AudioBusManager } from '@/audio/AudioBusManager';
import { AudioAssetLoader } from '@/audio/AudioAssetLoader';
import { AudioSettingsController } from '@/audio/AudioSettingsController';
import { AudioUnlockController } from '@/audio/AudioUnlockController';
import { AudioLifecycleController } from '@/audio/AudioLifecycleController';
import { AudioListenerSynchronizer } from '@/audio/AudioListenerSynchronizer';
import { VehicleAudioController } from '@/audio/vehicle/VehicleAudioController';
import { AmbientAudioController } from '@/audio/environment/AmbientAudioController';
import { SpatialAudioSource } from '@/audio/environment/SpatialAudioSource';
import { SubtitleTrack } from '@/ui/subtitles/SubtitleTrack';
import { createDemoSubtitleTrack } from '@/ui/subtitles/SubtitleTrack';
import { SubtitleController } from '@/ui/subtitles/SubtitleController';
import { SubtitleView } from '@/ui/subtitles/SubtitleView';
import { HudView } from '@/ui/hud/HudView';
import type { HudSnapshot } from '@/config/hudConfig';
import { driveDirectionLabel } from '@/config/hudConfig';
import { AudioUnlockScreen } from '@/ui/audio/AudioUnlockScreen';
import { AudioSettingsView } from '@/ui/audio/AudioSettingsView';
import type { SettingsBusId } from '@/config/hudConfig';
import { AudioDebugMetrics, type AudioDebugMetricsState } from '@/ui/audio/AudioDebugMetrics';

const BUS_ORDER = [
  'master',
  'engine',
  'vehicle',
  'tires',
  'road',
  'collisions',
  'environment',
  'narrative',
  'supernatural',
  'music',
  'ui',
] as const;

export interface AudioManagerOptions {
  readonly config: AudioConfigBundle;
  readonly isDevelopment: boolean;
  readonly hudContainer: HTMLElement;
  readonly audioUnlockContainer: HTMLElement;
  readonly subtitleContainer: HTMLElement;
  readonly audioSettingsContainer: HTMLElement;
  readonly audioDebugContainer: HTMLElement;
}

export interface AudioFrameTelemetry {
  readonly cameraMode: CameraMode;
  readonly cameraPosition: Vec3;
  readonly cameraRotation: Quat;
  readonly lightsOn: boolean;
  readonly reducedMotion: boolean;
  readonly vehicle: VehicleAudioTelemetry;
}

export interface AudioManagerSnapshot {
  readonly state: AudioRuntimeState;
  readonly unlocked: boolean;
  readonly activeSounds: number;
  readonly listenerForward: Vec3;
  readonly busEffective: Record<string, number>;
  readonly vehicle: {
    readonly rpm: number;
    readonly load: number;
    readonly roadVolume: number;
    readonly windVolume: number;
    readonly tireVolume: number;
    readonly impactCount: number;
  };
}

/**
 * Public audio facade for the rest of the game. Owns the WebAudio engine, the
 * bus graph, every audio controller, and the HUD/subtitle/settings views.
 * The unlock screen is the only place `unlockAudio` may be triggered.
 */
export class AudioManager {
  private readonly options: AudioManagerOptions;
  private readonly runtimeConfig: AudioConfig;
  private engine: GameAudioEngine | null = null;
  private busManager: AudioBusManager | null = null;
  private settingsController: AudioSettingsController | null = null;
  private assetLoader: AudioAssetLoader | null = null;
  private vehicleAudio: VehicleAudioController;
  private ambient: AmbientAudioController | null = null;
  private spatial: SpatialAudioSource | null = null;
  private unlockController: AudioUnlockController | null = null;
  private lifecycleController: AudioLifecycleController | null = null;
  private listenerSynchronizer: AudioListenerSynchronizer | null = null;
  private readonly subtitleTrack = new SubtitleTrack(createDemoSubtitleTrack());
  private subtitleController: SubtitleController | null = null;
  private readonly subtitleView: SubtitleView;
  private readonly hudView: HudView;
  private readonly unlockScreen: AudioUnlockScreen;
  private readonly settingsView: AudioSettingsView;
  private readonly debugMetrics: AudioDebugMetrics;
  private muted = false;
  private debugVisible = false;

  constructor(options: AudioManagerOptions) {
    this.options = options;
    this.vehicleAudio = new VehicleAudioController(options.config);
    this.runtimeConfig = new AudioConfig({
      volumes: {
        master: options.config.audio.masterVolume,
        engine: options.config.audio.engineVolume,
        vehicle: options.config.audio.vehicleVolume,
        environment: options.config.audio.environmentVolume,
        narrative: options.config.audio.narrativeVolume,
        supernatural: options.config.audio.supernaturalVolume,
        music: options.config.audio.musicVolume,
        ui: options.config.audio.uiVolume,
      },
      subtitle: options.config.subtitle,
    });

    this.subtitleView = new SubtitleView(options.subtitleContainer);
    this.hudView = new HudView(options.hudContainer, {
      onToggleAudioLock: (): void => this.toggleMasterMute(),
    });
    this.unlockScreen = new AudioUnlockScreen(options.audioUnlockContainer, {
      onUnlock: (): void => void this.unlockAudio(),
    });
    this.settingsView = new AudioSettingsView(options.audioSettingsContainer, {
      onSetBusVolume: (busId, volume): void => this.setBusVolume(busId, volume),
      onToggleBusMuted: (busId): void => this.toggleBusMuted(busId),
      onToggleMasterMuted: (): void => this.toggleMasterMute(),
      onToggleSubtitles: (): void => this.toggleSubtitles(),
    });
    this.debugMetrics = new AudioDebugMetrics(options.audioDebugContainer);
  }

  async initialize(): Promise<void> {
    validateAudioConfig(this.options.config);

    if (!this.options.config.audio.enabled) {
      this.debugMetrics.update(this.buildDebugState());
      return;
    }

    const adapter = new BabylonAudioEngineAdapter(BUS_ORDER);
    await adapter.initialize();
    this.engine = adapter;

    const buses: GameAudioBus[] = [];
    for (const id of BUS_ORDER) {
      const bus = adapter.getBus(id);
      if (bus) buses.push(bus);
    }
    this.busManager = new AudioBusManager(buses, {
      master: defaultBusVolume('master'),
      engine: defaultBusVolume('engine'),
      vehicle: defaultBusVolume('vehicle'),
      environment: defaultBusVolume('environment'),
      narrative: defaultBusVolume('narrative'),
      supernatural: defaultBusVolume('supernatural'),
      music: defaultBusVolume('music'),
      ui: defaultBusVolume('ui'),
    });
    this.settingsController = new AudioSettingsController(this.runtimeConfig, this.busManager);

    this.assetLoader = new AudioAssetLoader(adapter);
    this.vehicleAudio.initialize(this.assetLoader);

    const config = this.options.config;
    this.ambient = new AmbientAudioController(config.ambient);
    await this.ambient.initialize(this.assetLoader, config.resources.ambient);

    this.spatial = new SpatialAudioSource('powerline', config.spatial.position, config.spatial);
    await this.spatial.initialize(this.assetLoader, config.resources.spatialHum);

    this.unlockController = new AudioUnlockController(adapter);
    this.lifecycleController = new AudioLifecycleController(adapter);
    this.listenerSynchronizer = new AudioListenerSynchronizer(adapter);

    this.subtitleController = new SubtitleController(this.runtimeConfig, {
      render: (cue): void => this.subtitleView.render(cue),
    });

    this.unlockScreen.update({ visible: true, unlocked: false, note: null });
    this.debugMetrics.update(this.buildDebugState());
  }

  /** Must be called from a user gesture (the unlock button). */
  async unlockAudio(): Promise<void> {
    if (!this.unlockController) return;
    const result = await this.unlockController.unlock();
    if (result.unlocked) {
      this.startAudioPlayback();
    }
    this.unlockScreen.hide();
    this.debugMetrics.update(this.buildDebugState());
  }

  /** Resets frame-derived sensing (after a vehicle reset, for example). */
  reset(): void {
    this.vehicleAudio.resetSensing();
    this.subtitleTrack.restart();
  }

  /** Handles audio-related input pulses (M mute, F6 debug). */
  handleInput(input: CameraInputState | undefined): void {
    if (!input) return;
    if (input.toggleAudioMute) {
      this.toggleMasterMute();
    }
    if (input.toggleAudioDebug) {
      this.toggleAudioDebug();
    }
  }

  getState(): AudioRuntimeState {
    return this.engine?.getState() ?? 'uninitialized';
  }

  isUnlocked(): boolean {
    return this.unlockController?.isUnlocked() ?? false;
  }

  isMasterMuted(): boolean {
    return this.muted;
  }

  toggleMasterMute(): void {
    this.muted = !this.muted;
    if (this.settingsController) {
      this.settingsController.toggleMasterMute();
    } else {
      this.runtimeConfig.toggleMasterMuted();
    }
    this.settingsView.update(this.buildSettingsState());
    this.debugMetrics.update(this.buildDebugState());
  }

  setBusVolume(busId: SettingsBusId, volume: number): void {
    this.runtimeConfig.setBusVolume(busId, volume);
    this.settingsView.update(this.buildSettingsState());
    this.debugMetrics.update(this.buildDebugState());
  }

  toggleBusMuted(busId: SettingsBusId): void {
    this.runtimeConfig.toggleMuted(busId);
    this.settingsView.update(this.buildSettingsState());
    this.debugMetrics.update(this.buildDebugState());
  }

  toggleSubtitles(): void {
    const config = this.runtimeConfig.getSubtitleConfig();
    this.runtimeConfig.setSubtitleConfig({ enabled: !config.enabled });
    this.settingsView.update(this.buildSettingsState());
  }

  toggleAudioDebug(): void {
    this.debugVisible = !this.debugVisible;
    this.debugMetrics.update(this.buildDebugState());
  }

  /** Per-frame update; telemetry comes from the app's render loop. */
  update(telemetry: AudioFrameTelemetry, dt: number, elapsed: number): void {
    if (!this.engine) {
      this.updateHud(telemetry, dt);
      return;
    }

    this.listenerSynchronizer?.update(
      telemetry.cameraPosition,
      telemetry.cameraRotation,
      telemetry.cameraMode,
    );

    this.vehicleAudio.update(telemetry.vehicle, dt, elapsed);
    this.ambient?.update(dt);

    const cue = this.subtitleTrack.update(dt);
    this.subtitleController?.present(cue);
    this.updateHud(telemetry, dt);
    this.settingsView.update(this.buildSettingsState());
    this.debugMetrics.update(this.buildDebugState());
  }

  pause(): void {
    if (!this.engine) return;
    void this.engine.suspend();
    this.vehicleAudio.pause();
    this.ambient?.pause();
    this.spatial?.pause();
  }

  resume(): void {
    if (!this.engine) return;
    void this.engine.resume();
    this.vehicleAudio.resume();
    this.ambient?.resume();
    this.spatial?.resume();
  }

  dispose(): void {
    this.lifecycleController?.dispose();
    this.settingsController?.dispose();
    this.vehicleAudio.dispose();
    this.ambient?.dispose();
    this.spatial?.dispose();
    this.busManager?.dispose();
    this.engine?.dispose();
    this.assetLoader?.dispose();
    this.engine = null;
  }

  getSnapshot(): AudioManagerSnapshot {
    const vehicleSnapshot = this.vehicleAudio.getSnapshot();
    const busEffective: Record<string, number> = {};
    const managerSnapshot = this.busManager?.getSnapshot();
    if (managerSnapshot) {
      for (const key of Object.keys(managerSnapshot)) {
        busEffective[key] = managerSnapshot[key]?.effective ?? 0;
      }
    }
    return {
      state: this.getState(),
      unlocked: this.isUnlocked(),
      activeSounds: this.engine?.activeSoundCount ?? 0,
      listenerForward: this.listenerSynchronizer?.getForward() ?? { x: 0, y: 0, z: 1 },
      busEffective,
      vehicle: {
        rpm: vehicleSnapshot.estimatedRpm,
        load: vehicleSnapshot.load,
        roadVolume: vehicleSnapshot.roadVolume,
        windVolume: vehicleSnapshot.windVolume,
        tireVolume: vehicleSnapshot.tireVolume,
        impactCount: vehicleSnapshot.impactCount,
      },
    };
  }

  private startAudioPlayback(): void {
    this.vehicleAudio.start();
    this.ambient?.start();
    this.spatial?.start();
  }

  private updateHud(telemetry: AudioFrameTelemetry, dt: number): void {
    void dt;
    const motion = telemetry.vehicle.motion;
    const snapshot: HudSnapshot = {
      speedKph: Math.round(Math.abs(motion.speedKilometersPerHour)),
      directionLabel: driveDirectionLabel(motion.direction),
      handbrake: motion.handbrake,
      lightsOn: telemetry.lightsOn,
      audioLocked: !this.isUnlocked(),
      muted: this.isMasterMuted(),
      reducedMotion: telemetry.reducedMotion,
    };
    this.hudView.update(snapshot);
  }

  private buildSettingsState(): {
    busVolumes: Record<AudioBusId, number>;
    busMuted: Record<AudioBusId, boolean>;
    masterMuted: boolean;
    subtitlesEnabled: boolean;
    visible: boolean;
  } {
    const settings = this.settingsController?.getSnapshot();
    return {
      busVolumes: settings?.busVolumes ?? defaultVolumes(),
      busMuted: settings?.busMuted ?? defaultMutes(),
      masterMuted: settings?.masterMuted ?? this.runtimeConfig.isMasterMuted(),
      subtitlesEnabled: this.runtimeConfig.getSubtitleConfig().enabled,
      visible: this.debugVisible,
    };
  }

  private buildDebugState(): AudioDebugMetricsState {
    const snapshot = this.getSnapshot();
    return {
      state: snapshot.state,
      visible: this.debugVisible,
      unlocked: snapshot.unlocked,
      listenerForward: snapshot.listenerForward,
      activeSounds: snapshot.activeSounds,
      busEffective: Object.entries(snapshot.busEffective).map(([id, effective]) => ({
        id,
        effective,
      })),
      vehicle: [
        { id: 'rpm', value: Math.round(snapshot.vehicle.rpm) },
        { id: 'load', value: snapshot.vehicle.load },
        { id: 'road', value: snapshot.vehicle.roadVolume },
        { id: 'wind', value: snapshot.vehicle.windVolume },
        { id: 'tire', value: snapshot.vehicle.tireVolume },
        { id: 'impacts', value: snapshot.vehicle.impactCount },
      ],
    };
  }
}

function defaultVolumes(): Record<AudioBusId, number> {
  const volumes = {} as Record<AudioBusId, number>;
  for (const id of BUS_ORDER) volumes[id] = defaultBusVolume(id);
  return volumes;
}

function defaultMutes(): Record<AudioBusId, boolean> {
  const mutes = {} as Record<AudioBusId, boolean>;
  for (const id of BUS_ORDER) mutes[id] = false;
  return mutes;
}
