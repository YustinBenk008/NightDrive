export interface AudioUnlockScreenCallbacks {
  readonly onUnlock: () => void;
}

export interface AudioUnlockScreenState {
  readonly visible: boolean;
  readonly unlocked: boolean;
  readonly note: string | null;
}

const UNLOCK_TITLE = 'ACTIVAR AUDIO';
const UNLOCK_BUTTON = 'Comenzar';
const UNLOCK_SUBTITLE = 'El motor, el viento y la noche necesitan tu permiso para sonar.';
const NOTE_OK = 'Audio activado.';

/**
 * Full-screen audio unlock overlay. It is the ONLY place the audio engine's
 * `unlock()` is allowed to run, so it is always called from a real click
 * handler. The rest of the game keeps rendering behind it.
 */
export class AudioUnlockScreen {
  private readonly container: HTMLElement;
  private readonly callbacks: AudioUnlockScreenCallbacks;
  private readonly button: HTMLButtonElement;
  private readonly note: HTMLElement;
  private readonly onUnlockClick = (): void => {
    this.callbacks.onUnlock();
  };
  private visible = false;

  constructor(container: HTMLElement, callbacks: AudioUnlockScreenCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.container.innerHTML = `
      <div class="audio-unlock-card">
        <h1 class="audio-unlock-title">${UNLOCK_TITLE}</h1>
        <p class="audio-unlock-subtitle">${UNLOCK_SUBTITLE}</p>
        <button type="button" class="audio-unlock-button" data-action="unlock">${UNLOCK_BUTTON}</button>
        <p class="audio-unlock-note" data-role="note" style="display:none;"></p>
      </div>
    `;
    this.button = this.requireElement<HTMLButtonElement>('[data-action="unlock"]');
    this.note = this.requireElement('[data-role="note"]');
    this.button.addEventListener('click', this.onUnlockClick);
    this.render({ visible: true, unlocked: false, note: null });
  }

  update(state: AudioUnlockScreenState): void {
    const next = state.visible || state.unlocked;
    if (next === this.visible) return;
    this.visible = next;
    this.render(state);
  }

  /** Force-hides the overlay (called by the app after a successful unlock). */
  hide(): void {
    if (!this.visible) return;
    this.visible = false;
    this.render({ visible: false, unlocked: true, note: NOTE_OK });
  }

  dispose(): void {
    this.button.removeEventListener('click', this.onUnlockClick);
    this.visible = false;
    this.container.style.display = 'none';
    this.container.innerHTML = '';
  }

  private render(state: AudioUnlockScreenState): void {
    this.container.style.display = state.visible && !state.unlocked ? 'flex' : 'none';
    this.note.textContent = state.note ?? '';
    this.note.style.display = state.note ? 'block' : 'none';
  }

  private requireElement<T extends HTMLElement>(selector: string): T {
    const el = this.container.querySelector<T>(selector);
    if (!el) {
      throw new Error(`Missing audio-unlock element: ${selector}`);
    }
    return el;
  }
}
