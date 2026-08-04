import type { AudioBusId } from '@/config/audioConfig';
import type { SettingsBusId } from '@/config/hudConfig';
import type { AudioSettingsControllerSnapshot } from '@/audio/AudioSettingsController';
export interface AudioSettingsViewCallbacks {
  readonly onSetBusVolume: (busId: SettingsBusId, volume: number) => void;
  readonly onToggleBusMuted: (busId: SettingsBusId) => void;
  readonly onToggleMasterMuted: () => void;
  readonly onToggleSubtitles: () => void;
}

export interface AudioSettingsViewState extends AudioSettingsControllerSnapshot {
  readonly subtitlesEnabled: boolean;
  readonly visible: boolean;
}

const EXPOSED_BUSES: readonly SettingsBusId[] = [
  'master',
  'engine',
  'vehicle',
  'environment',
  'ui',
];

const ALL_BUS_IDS: readonly AudioBusId[] = [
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
];

const BUS_LABELS: Record<SettingsBusId, string> = {
  master: 'Master',
  engine: 'Motor',
  vehicle: 'Vehículo',
  environment: 'Ambiente',
  ui: 'Interfaz',
};

/**
 * Compact audio settings panel. Exposes the high-level buses (master, engine,
 * vehicle, environment, UI) with volume and mute toggles, plus master mute and
 * subtitle enable/disable. Toggled from the F6 audio-debug key; writes are
 * forwarded to the settings controller, which applies them to the audio graph.
 */
export class AudioSettingsView {
  private readonly container: HTMLElement;
  private readonly callbacks: AudioSettingsViewCallbacks;
  private visible = false;
  private lastState: AudioSettingsViewState | null = null;

  constructor(container: HTMLElement, callbacks: AudioSettingsViewCallbacks) {
    this.container = container;
    this.container.style.display = 'none';
    this.callbacks = callbacks;
    const rows = EXPOSED_BUSES.map(
      (busId) => `
        <div class="audio-settings-row" data-bus="${busId}">
          <span class="audio-settings-label">${BUS_LABELS[busId]}</span>
          <button type="button" class="audio-settings-step" data-step="down">−</button>
          <span class="audio-settings-value" data-role="volume">0%</span>
          <button type="button" class="audio-settings-step" data-step="up">+</button>
          <button type="button" class="audio-settings-mute" data-role="mute" aria-pressed="false">Sonido</button>
        </div>
      `,
    ).join('');

    this.container.innerHTML = `
      <div class="audio-settings-panel">
        <h2 class="audio-settings-title">Ajustes de audio</h2>
        <div class="audio-settings-toggles">
          <label class="audio-settings-check">
            <input type="checkbox" data-role="master-mute" />
            Silenciar todo
          </label>
          <label class="audio-settings-check">
            <input type="checkbox" data-role="subtitles" />
            Subtítulos
          </label>
        </div>
        ${rows}
      </div>
    `;

    const masterMute = this.requireElement<HTMLInputElement>('[data-role="master-mute"]');
    const subtitles = this.requireElement<HTMLInputElement>('[data-role="subtitles"]');
    masterMute.addEventListener('change', (): void => this.callbacks.onToggleMasterMuted());
    subtitles.addEventListener('change', (): void => this.callbacks.onToggleSubtitles());

    for (const busId of EXPOSED_BUSES) {
      const down = this.requireElement<HTMLElement>(`[data-bus="${busId}"] [data-step="down"]`);
      const up = this.requireElement<HTMLElement>(`[data-bus="${busId}"] [data-step="up"]`);
      const mute = this.requireElement<HTMLElement>(`[data-bus="${busId}"] [data-role="mute"]`);
      down.addEventListener('click', (): void => {
        this.callbacks.onSetBusVolume(busId, (this.lastState?.busVolumes[busId] ?? 1) - 0.1);
      });
      up.addEventListener('click', (): void => {
        this.callbacks.onSetBusVolume(busId, (this.lastState?.busVolumes[busId] ?? 1) + 0.1);
      });
      mute.addEventListener('click', (): void => this.callbacks.onToggleBusMuted(busId));
    }

    this.render({
      busVolumes: initialBusVolumes(),
      busMuted: initialBusMuted(),
      masterMuted: false,
      subtitlesEnabled: true,
      visible: false,
    });
  }

  update(state: AudioSettingsViewState): void {
    if (state.visible !== this.visible) {
      this.visible = state.visible;
      this.container.style.display = state.visible ? 'flex' : 'none';
    }
    this.render(state);
  }

  getVisible(): boolean {
    return this.visible;
  }

  private render(state: AudioSettingsViewState): void {
    this.lastState = state;
    const masterMute = this.requireElement<HTMLInputElement>('[data-role="master-mute"]');
    const subtitles = this.requireElement<HTMLInputElement>('[data-role="subtitles"]');
    masterMute.checked = state.masterMuted;
    subtitles.checked = state.subtitlesEnabled;

    for (const busId of EXPOSED_BUSES) {
      const volume = state.busVolumes[busId];
      const muted = state.busMuted[busId];
      const valueEl = this.container.querySelector<HTMLElement>(
        `[data-bus="${busId}"] [data-role="volume"]`,
      );
      const muteEl = this.container.querySelector<HTMLElement>(
        `[data-bus="${busId}"] [data-role="mute"]`,
      );
      if (valueEl) {
        valueEl.textContent = `${Math.round((volume ?? 0) * 100)}%`;
      }
      if (muteEl) {
        const pressed = muted ?? false;
        muteEl.setAttribute('aria-pressed', pressed ? 'true' : 'false');
        muteEl.classList.toggle('is-active', pressed);
      }
    }
  }

  private requireElement<T extends HTMLElement>(selector: string): T {
    const el = this.container.querySelector<T>(selector);
    if (!el) {
      throw new Error(`Missing audio-settings element: ${selector}`);
    }
    return el;
  }
}

function initialBusVolumes(): Record<AudioBusId, number> {
  const volumes = {} as Record<AudioBusId, number>;
  for (const busId of ALL_BUS_IDS) volumes[busId] = 1;
  return volumes;
}

function initialBusMuted(): Record<AudioBusId, boolean> {
  const muted = {} as Record<AudioBusId, boolean>;
  for (const busId of ALL_BUS_IDS) muted[busId] = false;
  return muted;
}
