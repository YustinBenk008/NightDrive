import type { RawVehicleInput } from './VehicleInputState';

/**
 * Captures raw keyboard state via `keydown` / `keyup` listeners.
 *
 * Call `getRaw()` each frame to obtain a snapshot; the internal `reset`
 * flag is automatically consumed on snapshot so the vehicle simulation
 * sees a single-frame pulse.
 */
export class KeyboardVehicleInput {
  private readonly raw = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    handbrake: false,
    reset: false,
  };

  private readonly boundDown: (e: KeyboardEvent) => void;
  private readonly boundUp: (e: KeyboardEvent) => void;

  constructor() {
    this.boundDown = (e: KeyboardEvent): void => this.onKey(e, true);
    this.boundUp = (e: KeyboardEvent): void => this.onKey(e, false);

    window.addEventListener('keydown', this.boundDown);
    window.addEventListener('keyup', this.boundUp);
  }

  /** Returns a snapshot of the current raw input state. */
  public getRaw(): RawVehicleInput {
    // Snapshot before consuming the one-shot `reset` flag.
    const result: RawVehicleInput = { ...this.raw };
    // Consume the reset pulse so it only fires once.
    this.raw.reset = false;
    return result;
  }

  /** Removes DOM event listeners. Call on teardown. */
  public dispose(): void {
    window.removeEventListener('keydown', this.boundDown);
    window.removeEventListener('keyup', this.boundUp);
  }

  // ── private ──────────────────────────────────

  private onKey(e: KeyboardEvent, pressed: boolean): void {
    // Ignore OS key-repeat; we track press / release only.
    if (e.repeat) return;

    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':
        this.raw.forward = pressed;
        break;
      case 'KeyS':
      case 'ArrowDown':
        this.raw.backward = pressed;
        break;
      case 'KeyA':
      case 'ArrowLeft':
        this.raw.left = pressed;
        break;
      case 'KeyD':
      case 'ArrowRight':
        this.raw.right = pressed;
        break;
      case 'Space':
        this.raw.handbrake = pressed;
        // Prevent the page from scrolling when space is held.
        e.preventDefault();
        break;
      case 'KeyR':
        if (pressed) this.raw.reset = true;
        break;
      default:
        break;
    }
  }
}
