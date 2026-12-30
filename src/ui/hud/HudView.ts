import { serializeHudSnapshot, type HudSnapshot } from '@/config/hudConfig';

export interface HudViewCallbacks {
  readonly onToggleAudioLock: () => void;
}

const EMPTY_SNAPSHOT: HudSnapshot = {
  speedKph: 0,
  directionLabel: 'N',
  handbrake: false,
  lightsOn: false,
  audioLocked: true,
  muted: false,
  reducedMotion: false,
};

/**
 * Minimal driver HUD: speed, gear (D/N/R), handbrake, lights, audio lock and
 * mute. Follows the state-driven pattern — the DOM is only written when the
 * serialized snapshot changes, so the HUD is cheap to drive from the game loop.
 */
export class HudView {
  private readonly container: HTMLElement;
  private readonly callbacks: HudViewCallbacks;
  private readonly speed: HTMLElement;
  private readonly gear: HTMLElement;
  private readonly handbrake: HTMLElement;
  private readonly lights: HTMLElement;
  private readonly audioLocked: HTMLElement;
  private readonly muteButton: HTMLButtonElement;
  private readonly onMuteClick = (): void => {
    this.callbacks.onToggleAudioLock();
  };
  private previousSerialized: string | null = null;
  private renderCount = 0;

  constructor(container: HTMLElement, callbacks: HudViewCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.container.innerHTML = `
      <div class="hud-root">
        <div class="hud-speed">
          <span class="hud-speed-value" data-role="speed">0</span>
          <span class="hud-speed-unit">km/h</span>
        </div>
        <div class="hud-row">
          <span class="hud-gear" data-role="gear">N</span>
          <span class="hud-pill" data-role="handbrake" aria-label="Freno de mano">P</span>
          <span class="hud-pill" data-role="lights" aria-label="Luces">L</span>
        </div>
        <div class="hud-row hud-row-sub">
          <button type="button" class="hud-mute" data-action="toggle-audio" aria-pressed="true">Audio</button>
          <span class="hud-pill is-off" data-role="audio-locked" aria-label="Audio bloqueado">🔇</span>
        </div>
      </div>
    `;

    this.speed = this.requireElement('[data-role="speed"]');
    this.gear = this.requireElement('[data-role="gear"]');
    this.handbrake = this.requireElement('[data-role="handbrake"]');
    this.lights = this.requireElement('[data-role="lights"]');
    this.audioLocked = this.requireElement('[data-role="audio-locked"]');
    this.muteButton = this.requireElement<HTMLButtonElement>('[data-action="toggle-audio"]');

    this.muteButton.addEventListener('click', this.onMuteClick);

    this.update(EMPTY_SNAPSHOT);
  }

  /** Re-renders only when the serialized snapshot changed. */
  update(snapshot: HudSnapshot): void {
    const serialized = serializeHudSnapshot(snapshot);
    if (serialized === this.previousSerialized) return;
    this.previousSerialized = serialized;
    this.render(snapshot);
  }

  getRenderCount(): number {
    return this.renderCount;
  }

  dispose(): void {
    this.muteButton.removeEventListener('click', this.onMuteClick);
    this.previousSerialized = null;
    this.container.innerHTML = '';
  }

  private render(snapshot: HudSnapshot): void {
    this.renderCount++;
    this.speed.textContent = String(snapshot.speedKph);
    this.gear.textContent = snapshot.directionLabel;
    this.setPill(this.handbrake, snapshot.handbrake, 'P', 'Freno de mano');
    this.setPill(this.lights, snapshot.lightsOn, 'L', 'Luces');
    this.audioLocked.textContent = snapshot.audioLocked ? '🔇' : '🔊';
    this.audioLocked.classList.toggle('is-off', snapshot.audioLocked);
    this.muteButton.setAttribute('aria-pressed', snapshot.muted ? 'true' : 'false');
    this.muteButton.classList.toggle('is-active', snapshot.muted);
  }

  private setPill(pill: HTMLElement, active: boolean, text: string, label: string): void {
    pill.textContent = text;
    pill.setAttribute('aria-label', label);
    pill.classList.toggle('is-off', !active);
  }

  private requireElement<T extends HTMLElement>(selector: string): T {
    const el = this.container.querySelector<T>(selector);
    if (!el) {
      throw new Error(`Missing hud element: ${selector}`);
    }
    return el;
  }
}
