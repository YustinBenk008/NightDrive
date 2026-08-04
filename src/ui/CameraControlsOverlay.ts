import type { CameraMode } from '@/camera/CameraMode';

/** Serializable camera state the overlay renders. */
export interface CameraOverlayState {
  readonly mode: CameraMode;
  readonly pointerLocked: boolean;
  readonly reducedMotion: boolean;
  readonly vibrationEnabled: boolean;
  readonly error: string | null;
}

/** App-side actions the overlay buttons trigger. */
export interface CameraOverlayCallbacks {
  readonly onToggleReducedMotion: () => void;
  readonly onToggleVibration: () => void;
}

const PROMPT_TEXT = 'Haz clic para mirar alrededor';
const REDUCED_MOTION_LABEL = 'Movimiento reducido';
const VIBRATION_LABEL = 'Vibración';
const STATE_ON = 'Activo';
const STATE_OFF = 'Inactivo';
const HINT_MODE = 'Modo cámara';
const HINT_RECENTER = 'Re-centrar vista';
const HINT_REDUCED_MOTION = 'Movimiento reducido';
const HINT_VIBRATION = 'Vibración';
const HINT_DEBUG = 'Modo debug';
const HINT_ANCHOR_DEBUG = 'Anclas de cabina';

/**
 * State-driven overlay for the camera system. Builds its DOM once against the
 * `#camera-controls` container and only writes to the DOM when the serialized
 * state changes, so per-frame `update()` calls are cheap no-ops.
 */
export class CameraControlsOverlay {
  private readonly container: HTMLElement;
  private readonly callbacks: CameraOverlayCallbacks;
  private readonly prompt: HTMLElement;
  private readonly error: HTMLElement;
  private readonly reducedMotionButton: HTMLElement;
  private readonly vibrationButton: HTMLElement;
  private readonly reducedMotionState: HTMLElement;
  private readonly vibrationState: HTMLElement;

  private previousSerializedState: string | null = null;
  private renderCount = 0;

  constructor(container: HTMLElement, callbacks: CameraOverlayCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.container.innerHTML = `
      <p class="camera-prompt" data-role="pointer-prompt" style="display:none;">${PROMPT_TEXT}</p>
      <div class="camera-toggles">
        <button type="button" class="camera-toggle" data-action="toggle-reduced-motion" aria-pressed="false">
          <span class="camera-toggle-label">${REDUCED_MOTION_LABEL}</span>
          <span class="camera-toggle-state" data-role="reduced-motion-state">${STATE_OFF}</span>
        </button>
        <button type="button" class="camera-toggle" data-action="toggle-vibration" aria-pressed="true">
          <span class="camera-toggle-label">${VIBRATION_LABEL}</span>
          <span class="camera-toggle-state" data-role="vibration-state">${STATE_ON}</span>
        </button>
      </div>
      <ul class="camera-hints" aria-label="Controles de cámara">
        <li><kbd>C</kbd><span>${HINT_MODE}</span></li>
        <li><kbd>V</kbd><span>${HINT_RECENTER}</span></li>
        <li><kbd>M</kbd><span>${HINT_REDUCED_MOTION}</span></li>
        <li><kbd>N</kbd><span>${HINT_VIBRATION}</span></li>
        <li><kbd>F4</kbd><span>${HINT_DEBUG}</span></li>
        <li><kbd>F5</kbd><span>${HINT_ANCHOR_DEBUG}</span></li>
      </ul>
      <p class="camera-error" data-role="pointer-error" style="display:none;"></p>
    `;

    this.prompt = this.requireElement('[data-role="pointer-prompt"]');
    this.error = this.requireElement('[data-role="pointer-error"]');
    this.reducedMotionButton = this.requireElement('[data-action="toggle-reduced-motion"]');
    this.vibrationButton = this.requireElement('[data-action="toggle-vibration"]');
    this.reducedMotionState = this.requireElement('[data-role="reduced-motion-state"]');
    this.vibrationState = this.requireElement('[data-role="vibration-state"]');

    this.reducedMotionButton.addEventListener('click', (): void => {
      this.callbacks.onToggleReducedMotion();
    });
    this.vibrationButton.addEventListener('click', (): void => {
      this.callbacks.onToggleVibration();
    });

    this.render({
      mode: 'driver',
      pointerLocked: false,
      reducedMotion: false,
      vibrationEnabled: true,
      error: null,
    });
  }

  /** Re-renders only when the serialized state actually changed. */
  update(state: CameraOverlayState): void {
    const serialized = this.serialize(state);
    if (serialized === this.previousSerializedState) return;
    this.previousSerializedState = serialized;
    this.render(state);
  }

  /** Number of DOM writes performed; lets tests assert no-op updates. */
  getRenderCount(): number {
    return this.renderCount;
  }

  private serialize(state: CameraOverlayState): string {
    return [
      state.mode,
      state.pointerLocked ? '1' : '0',
      state.reducedMotion ? '1' : '0',
      state.vibrationEnabled ? '1' : '0',
      state.error ?? '',
    ].join('|');
  }

  private render(state: CameraOverlayState): void {
    this.renderCount++;
    const showPrompt = state.mode === 'driver' && !state.pointerLocked;
    this.prompt.style.display = showPrompt ? 'block' : 'none';

    this.setPressed(this.reducedMotionButton, state.reducedMotion);
    this.setPressed(this.vibrationButton, state.vibrationEnabled);
    this.reducedMotionState.textContent = state.reducedMotion ? STATE_ON : STATE_OFF;
    this.vibrationState.textContent = state.vibrationEnabled ? STATE_ON : STATE_OFF;

    const errorText = state.error ?? '';
    this.error.textContent = errorText;
    this.error.style.display = errorText === '' ? 'none' : 'block';
  }

  private setPressed(button: HTMLElement, pressed: boolean): void {
    button.setAttribute('aria-pressed', pressed ? 'true' : 'false');
    button.classList.toggle('is-active', pressed);
  }

  private requireElement<T extends HTMLElement>(selector: string): T {
    const el = this.container.querySelector<T>(selector);
    if (!el) {
      throw new Error(`Missing camera-controls element: ${selector}`);
    }
    return el;
  }
}
