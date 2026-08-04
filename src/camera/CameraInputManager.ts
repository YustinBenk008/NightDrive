import { createCameraInputState } from '@/camera/CameraInputState';
import type { CameraInputState } from '@/camera/CameraInputState';
import type { CameraMode } from '@/camera/CameraMode';

const POINTER_LOCK_ERROR_MESSAGE = 'Pointer lock could not be acquired';

export interface CameraInputManagerOptions {
  /**
   * Accepts the development-only camera toggles (F4 debug mode, F5 cabin
   * anchor debug). Defaults to `import.meta.env.DEV` so production builds
   * reject them even if the keys are pressed.
   */
  readonly isDevelopment?: boolean;
}

/**
 * Owns all DOM input for the camera system: pointer-lock lifecycle, pointer
 * look deltas, and one-frame command pulses. Produces a fresh
 * `CameraInputState` per `poll()` call and never touches vehicle keys (WASD /
 * arrows are left to `KeyboardVehicleInput`).
 *
 * Testable in jsdom by stubbing `canvas.requestPointerLock` and
 * `document.pointerLockElement`; no real pointer lock is required.
 */
export class CameraInputManager {
  private readonly canvas: HTMLElement;
  private readonly isDevelopment: boolean;

  private mode: CameraMode = 'driver';
  private readonly lookDelta = { x: 0, y: 0 };
  private readonly pulses = {
    recenter: false,
    cycleMode: false,
    toggleDebug: false,
    toggleAnchorDebug: false,
    toggleReducedMotion: false,
    toggleVibration: false,
    toggleAudioMute: false,
    toggleAudioDebug: false,
  };
  private pointerLockError: string | null = null;
  private disposed = false;

  private readonly onPointerLockChangeBound = (): void => this.handlePointerLockChange();
  private readonly onPointerLockErrorBound = (): void => this.handlePointerLockError();
  private readonly onMouseMoveBound = (event: MouseEvent): void => this.handleMouseMove(event);
  private readonly onBlurBound = (): void => this.clearLook();
  private readonly onVisibilityChangeBound = (): void => this.handleVisibilityChange();
  private readonly onClickBound = (): void => this.handleCanvasClick();
  private readonly onKeyDownBound = (event: KeyboardEvent): void => this.handleKeyDown(event);

  constructor(canvas: HTMLElement, options: CameraInputManagerOptions = {}) {
    this.canvas = canvas;
    this.isDevelopment = options.isDevelopment ?? import.meta.env.DEV;

    document.addEventListener('pointerlockchange', this.onPointerLockChangeBound);
    document.addEventListener('pointerlockerror', this.onPointerLockErrorBound);
    document.addEventListener('mousemove', this.onMouseMoveBound);
    window.addEventListener('blur', this.onBlurBound);
    document.addEventListener('visibilitychange', this.onVisibilityChangeBound);
    canvas.addEventListener('click', this.onClickBound);
    window.addEventListener('keydown', this.onKeyDownBound);
  }

  /** Snapshot of one frame of camera input; deltas and pulses are consumed. */
  poll(): CameraInputState {
    const state = createCameraInputState();
    state.lookDeltaX = this.lookDelta.x;
    state.lookDeltaY = this.lookDelta.y;
    state.recenter = this.pulses.recenter;
    state.cycleMode = this.pulses.cycleMode;
    state.toggleDebug = this.pulses.toggleDebug;
    state.toggleAnchorDebug = this.pulses.toggleAnchorDebug;
    state.toggleReducedMotion = this.pulses.toggleReducedMotion;
    state.toggleVibration = this.pulses.toggleVibration;
    state.toggleAudioMute = this.pulses.toggleAudioMute;
    state.toggleAudioDebug = this.pulses.toggleAudioDebug;

    this.clearLook();
    this.pulses.recenter = false;
    this.pulses.cycleMode = false;
    this.pulses.toggleDebug = false;
    this.pulses.toggleAnchorDebug = false;
    this.pulses.toggleReducedMotion = false;
    this.pulses.toggleVibration = false;
    this.pulses.toggleAudioMute = false;
    this.pulses.toggleAudioDebug = false;
    return state;
  }

  /** Controls whether canvas clicks request pointer lock (driver only). */
  setMode(mode: CameraMode): void {
    this.mode = mode;
    // A mode transition drops any look movement that was still accumulating.
    this.clearLook();
  }

  getMode(): CameraMode {
    return this.mode;
  }

  /** True while the pointer is captured by this manager's canvas. */
  isPointerLocked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  /**
   * Last pointer-lock error, cleared when the lock is acquired. The overlay
   * reads this to restore the click prompt after a failed acquisition.
   */
  getPointerLockError(): string | null {
    return this.pointerLockError;
  }

  /** Removes every DOM listener and clears pending deltas. Idempotent. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    document.removeEventListener('pointerlockchange', this.onPointerLockChangeBound);
    document.removeEventListener('pointerlockerror', this.onPointerLockErrorBound);
    document.removeEventListener('mousemove', this.onMouseMoveBound);
    window.removeEventListener('blur', this.onBlurBound);
    document.removeEventListener('visibilitychange', this.onVisibilityChangeBound);
    this.canvas.removeEventListener('click', this.onClickBound);
    window.removeEventListener('keydown', this.onKeyDownBound);
    this.clearLook();
  }

  private handleCanvasClick(): void {
    if (this.mode !== 'driver' || this.isPointerLocked()) return;
    // `requestPointerLock` must be called from a user gesture. Newer browsers
    // return a promise that rejects when the browser denies the request.
    const result = this.canvas.requestPointerLock();
    if (result instanceof Promise) {
      result.catch(() => {
        this.pointerLockError = POINTER_LOCK_ERROR_MESSAGE;
      });
    }
  }

  private handlePointerLockChange(): void {
    if (this.isPointerLocked()) {
      // Reacquisition preserves head orientation: no synthetic look delta.
      this.pointerLockError = null;
    } else {
      // Escape (or any other lock loss) must not leak stale movement.
      this.clearLook();
    }
  }

  private handlePointerLockError(): void {
    this.pointerLockError = POINTER_LOCK_ERROR_MESSAGE;
  }

  private handleMouseMove(event: MouseEvent): void {
    if (!this.isPointerLocked()) return;
    if (!Number.isFinite(event.movementX) || !Number.isFinite(event.movementY)) return;
    this.lookDelta.x += event.movementX;
    this.lookDelta.y += event.movementY;
  }

  private handleVisibilityChange(): void {
    if (document.hidden) {
      this.clearLook();
    }
  }

  private handleKeyDown(event: KeyboardEvent): void {
    if (event.repeat) return;
    switch (event.code) {
      case 'KeyC':
        this.pulses.cycleMode = true;
        break;
      case 'KeyV':
        this.pulses.recenter = true;
        break;
      case 'KeyM':
        this.pulses.toggleReducedMotion = true;
        if (this.isDevelopment) {
          this.pulses.toggleAudioMute = true;
        }
        break;
      case 'KeyN':
        this.pulses.toggleVibration = true;
        break;
      case 'F4':
        if (this.isDevelopment) {
          event.preventDefault();
          this.pulses.toggleDebug = true;
        }
        break;
      case 'F5':
        if (this.isDevelopment) {
          event.preventDefault();
          this.pulses.toggleAnchorDebug = true;
        }
        break;
      case 'F6':
        if (this.isDevelopment) {
          event.preventDefault();
          this.pulses.toggleAudioDebug = true;
        }
        break;
      default:
        break;
    }
  }

  private clearLook(): void {
    this.lookDelta.x = 0;
    this.lookDelta.y = 0;
  }
}
