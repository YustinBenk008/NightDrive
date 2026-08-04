import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CameraControlsOverlay } from '@/ui/CameraControlsOverlay';
import type { CameraOverlayState } from '@/ui/CameraControlsOverlay';

let container: HTMLDivElement;
let onToggleReducedMotion: () => void;
let onToggleVibration: () => void;

function createOverlay(): CameraControlsOverlay {
  return new CameraControlsOverlay(container, {
    onToggleReducedMotion,
    onToggleVibration,
  });
}

function baseState(overrides: Partial<CameraOverlayState> = {}): CameraOverlayState {
  return {
    mode: 'driver',
    pointerLocked: false,
    reducedMotion: false,
    vibrationEnabled: true,
    error: null,
    ...overrides,
  };
}

function query<T extends HTMLElement>(selector: string): T {
  const el = container.querySelector<T>(selector);
  if (!el) throw new Error(`Missing element ${selector}`);
  return el;
}

beforeEach(() => {
  container = document.createElement('div');
  onToggleReducedMotion = vi.fn<() => void>();
  onToggleVibration = vi.fn<() => void>();
});

describe('CameraControlsOverlay', () => {
  it('shows the Spanish prompt only for unlocked driver mode', () => {
    const overlay = createOverlay();
    const prompt = query<HTMLElement>('[data-role="pointer-prompt"]');

    // Constructor defaults: driver mode, pointer unlocked.
    expect(prompt.style.display).not.toBe('none');
    expect(prompt.textContent).toContain('Haz clic para mirar alrededor');

    // Locked driver mode hides the prompt.
    overlay.update(baseState({ pointerLocked: true }));
    expect(prompt.style.display).toBe('none');

    overlay.update(baseState({ pointerLocked: false }));
    expect(prompt.style.display).not.toBe('none');

    // Non-driver modes never show the prompt, locked or not.
    overlay.update(baseState({ mode: 'chase' }));
    expect(prompt.style.display).toBe('none');
    overlay.update(baseState({ mode: 'debug', pointerLocked: true }));
    expect(prompt.style.display).toBe('none');
  });

  it('reflects reduced-motion and vibration toggle state in the DOM', () => {
    const overlay = createOverlay();
    const reducedButton = query<HTMLElement>('[data-action="toggle-reduced-motion"]');
    const vibrationButton = query<HTMLElement>('[data-action="toggle-vibration"]');
    const reducedState = query<HTMLElement>('[data-role="reduced-motion-state"]');
    const vibrationState = query<HTMLElement>('[data-role="vibration-state"]');

    expect(reducedButton.getAttribute('aria-pressed')).toBe('false');
    expect(reducedState.textContent).toBe('Inactivo');
    expect(vibrationButton.getAttribute('aria-pressed')).toBe('true');
    expect(vibrationState.textContent).toBe('Activo');

    overlay.update(baseState({ reducedMotion: true, vibrationEnabled: false }));

    expect(reducedButton.getAttribute('aria-pressed')).toBe('true');
    expect(reducedState.textContent).toBe('Activo');
    expect(vibrationButton.getAttribute('aria-pressed')).toBe('false');
    expect(vibrationState.textContent).toBe('Inactivo');
  });

  it('does not touch the DOM when the serialized state is unchanged', () => {
    const overlay = createOverlay();

    overlay.update(baseState({ reducedMotion: true }));
    const rendersAfterChange = overlay.getRenderCount();
    const markupAfterChange = container.innerHTML;

    overlay.update(baseState({ reducedMotion: true }));
    expect(overlay.getRenderCount()).toBe(rendersAfterChange);
    expect(container.innerHTML).toBe(markupAfterChange);
  });

  it('renders each distinct state exactly once', () => {
    const overlay = createOverlay();
    overlay.update(baseState({ reducedMotion: true }));
    overlay.update(baseState({ reducedMotion: true }));
    overlay.update(baseState({ vibrationEnabled: false }));
    overlay.update(baseState({ pointerLocked: true }));
    overlay.update(baseState({ pointerLocked: true }));
    expect(overlay.getRenderCount()).toBe(4);
  });

  it('shows and clears the pointer-lock error text', () => {
    const overlay = createOverlay();
    const error = query<HTMLElement>('[data-role="pointer-error"]');

    expect(error.style.display).toBe('none');

    overlay.update(baseState({ error: 'Pointer lock could not be acquired' }));
    expect(error.style.display).not.toBe('none');
    expect(error.textContent).toBe('Pointer lock could not be acquired');

    overlay.update(baseState({ error: null }));
    expect(error.style.display).toBe('none');
  });

  it('wires the toggle buttons back to the app callbacks', () => {
    createOverlay();
    query<HTMLElement>('[data-action="toggle-reduced-motion"]').click();
    query<HTMLElement>('[data-action="toggle-vibration"]').click();

    expect(onToggleReducedMotion).toHaveBeenCalledTimes(1);
    expect(onToggleVibration).toHaveBeenCalledTimes(1);
  });
});
