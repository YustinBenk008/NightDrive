import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CameraInputManager } from '@/camera/CameraInputManager';

/**
 * CameraInputManager is DOM-event driven. jsdom provides no real pointer lock,
 * so `document.pointerLockElement` and `canvas.requestPointerLock` are stubbed
 * here and `pointerlockchange` / `pointerlockerror` events drive the manager's
 * view of the lock lifecycle.
 */
let canvas: HTMLCanvasElement;
let requestLock: () => Promise<void>;
let lockedElement: HTMLElement | null;

function setPointerLock(element: HTMLElement | null): void {
  lockedElement = element;
  document.dispatchEvent(new Event('pointerlockchange'));
}

function setVisibilityHidden(hidden: boolean): void {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  document.dispatchEvent(new Event('visibilitychange'));
}

function move(dx: number, dy: number): void {
  document.dispatchEvent(new MouseEvent('mousemove', { movementX: dx, movementY: dy }));
}

function press(code: string, repeat = false): void {
  window.dispatchEvent(new KeyboardEvent('keydown', { code, repeat }));
}

function createManager(isDevelopment = true): CameraInputManager {
  return new CameraInputManager(canvas, { isDevelopment });
}

beforeEach(() => {
  canvas = document.createElement('canvas');
  requestLock = vi.fn<() => Promise<void>>(() => Promise.resolve());
  canvas.requestPointerLock = requestLock;
  lockedElement = null;
  Object.defineProperty(document, 'pointerLockElement', {
    configurable: true,
    get: () => lockedElement,
  });
});

describe('CameraInputManager pointer-lock lifecycle', () => {
  it('requests pointer lock on canvas click only in driver mode', () => {
    const manager = createManager();
    expect(manager.getMode()).toBe('driver');

    canvas.dispatchEvent(new MouseEvent('click'));
    expect(requestLock).toHaveBeenCalledTimes(1);

    manager.setMode('chase');
    canvas.dispatchEvent(new MouseEvent('click'));
    expect(requestLock).toHaveBeenCalledTimes(1);

    manager.setMode('debug');
    canvas.dispatchEvent(new MouseEvent('click'));
    expect(requestLock).toHaveBeenCalledTimes(1);

    manager.setMode('driver');
    canvas.dispatchEvent(new MouseEvent('click'));
    expect(requestLock).toHaveBeenCalledTimes(2);
  });

  it('does not request a second lock while already locked', () => {
    createManager();
    setPointerLock(canvas);

    canvas.dispatchEvent(new MouseEvent('click'));
    expect(requestLock).not.toHaveBeenCalled();
  });

  it('accumulates look deltas only while the pointer is locked', () => {
    const manager = createManager();

    move(10, 5);
    expect(manager.poll().lookDeltaX).toBe(0);
    expect(manager.poll().lookDeltaY).toBe(0);

    setPointerLock(canvas);
    move(10, 5);
    move(4, 2);
    const state = manager.poll();
    expect(state.lookDeltaX).toBe(14);
    expect(state.lookDeltaY).toBe(7);
  });

  it('poll consumes deltas and one-frame command pulses', () => {
    const manager = createManager();
    setPointerLock(canvas);

    move(3, -2);
    press('KeyC');
    press('KeyV');
    press('KeyB');
    press('KeyM');
    press('KeyN');
    press('F4');
    press('F5');
    press('F6');

    const first = manager.poll();
    expect(first.lookDeltaX).toBe(3);
    expect(first.lookDeltaY).toBe(-2);
    expect(first.cycleMode).toBe(true);
    expect(first.recenter).toBe(true);
    expect(first.toggleReducedMotion).toBe(true);
    expect(first.toggleAudioMute).toBe(true);
    expect(first.toggleVibration).toBe(true);
    expect(first.toggleDebug).toBe(true);
    expect(first.toggleAnchorDebug).toBe(true);
    expect(first.toggleAudioDebug).toBe(true);

    const second = manager.poll();
    expect(second.lookDeltaX).toBe(0);
    expect(second.lookDeltaY).toBe(0);
    expect(second.cycleMode).toBe(false);
    expect(second.recenter).toBe(false);
    expect(second.toggleReducedMotion).toBe(false);
    expect(second.toggleAudioMute).toBe(false);
    expect(second.toggleVibration).toBe(false);
    expect(second.toggleDebug).toBe(false);
    expect(second.toggleAnchorDebug).toBe(false);
    expect(second.toggleAudioDebug).toBe(false);
  });

  it('keeps KeyM (audio mute) and KeyB (reduced motion) independent in dev and prod', () => {
    const dev = createManager(true);
    press('KeyM');
    const devMute = dev.poll();
    expect(devMute.toggleAudioMute).toBe(true);
    expect(devMute.toggleReducedMotion).toBe(false);

    const prod = createManager(false);
    press('KeyM');
    const prodMute = prod.poll();
    expect(prodMute.toggleAudioMute).toBe(true);
    expect(prodMute.toggleReducedMotion).toBe(false);

    press('KeyB');
    const prodMotion = prod.poll();
    expect(prodMotion.toggleReducedMotion).toBe(true);
    expect(prodMotion.toggleAudioMute).toBe(false);
  });

  it('ignores key repeat events', () => {
    const manager = createManager();
    press('KeyC', true);
    expect(manager.poll().cycleMode).toBe(false);
  });

  it('accepts development-only toggles only in development builds', () => {
    const dev = createManager(true);
    press('F4');
    press('F5');
    press('F6');
    const devState = dev.poll();
    expect(devState.toggleDebug).toBe(true);
    expect(devState.toggleAnchorDebug).toBe(true);
    expect(devState.toggleAudioDebug).toBe(true);

    const prod = createManager(false);
    press('F4');
    press('F5');
    press('F6');
    const prodState = prod.poll();
    expect(prodState.toggleDebug).toBe(false);
    expect(prodState.toggleAnchorDebug).toBe(false);
    expect(prodState.toggleAudioDebug).toBe(false);
  });

  it('clears accumulated deltas on blur, visibility loss, and mode change', () => {
    const manager = createManager();
    setPointerLock(canvas);

    move(10, 10);
    window.dispatchEvent(new Event('blur'));
    expect(manager.poll().lookDeltaX).toBe(0);
    expect(manager.poll().lookDeltaY).toBe(0);

    move(10, 10);
    setVisibilityHidden(true);
    expect(manager.poll().lookDeltaX).toBe(0);
    expect(manager.poll().lookDeltaY).toBe(0);

    move(10, 10);
    manager.setMode('chase');
    expect(manager.poll().lookDeltaX).toBe(0);
    expect(manager.poll().lookDeltaY).toBe(0);
  });

  it('clears deltas on lock loss and reacquires with no synthetic look delta', () => {
    const manager = createManager();
    setPointerLock(canvas);
    move(10, 10);

    setPointerLock(null);
    expect(manager.isPointerLocked()).toBe(false);
    expect(manager.poll().lookDeltaX).toBe(0);
    expect(manager.poll().lookDeltaY).toBe(0);

    setPointerLock(canvas);
    expect(manager.isPointerLocked()).toBe(true);
    const reacquired = manager.poll();
    expect(reacquired.lookDeltaX).toBe(0);
    expect(reacquired.lookDeltaY).toBe(0);
  });

  it('exposes and clears the pointer-lock error', () => {
    const manager = createManager();
    expect(manager.getPointerLockError()).toBeNull();

    document.dispatchEvent(new Event('pointerlockerror'));
    expect(manager.getPointerLockError()).not.toBeNull();

    setPointerLock(canvas);
    expect(manager.getPointerLockError()).toBeNull();
  });

  it('dispose removes all listeners and is idempotent', () => {
    const manager = createManager();
    manager.dispose();
    manager.dispose();

    canvas.dispatchEvent(new MouseEvent('click'));
    expect(requestLock).not.toHaveBeenCalled();

    setPointerLock(canvas);
    move(10, 10);
    press('KeyC');
    const state = manager.poll();
    expect(state.lookDeltaX).toBe(0);
    expect(state.cycleMode).toBe(false);
  });

  it('dispose clears pending look deltas', () => {
    const manager = createManager();
    setPointerLock(canvas);
    move(5, 5);
    manager.dispose();
    const state = manager.poll();
    expect(state.lookDeltaX).toBe(0);
    expect(state.lookDeltaY).toBe(0);
  });
});
