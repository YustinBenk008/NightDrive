import { describe, it, expect, afterEach } from 'vitest';
import { KeyboardVehicleInput } from '@/input/KeyboardVehicleInput';

function press(code: string): void {
  window.dispatchEvent(new KeyboardEvent('keydown', { code }));
}

function release(code: string): void {
  window.dispatchEvent(new KeyboardEvent('keyup', { code }));
}

afterEach(() => {
  // Release everything so listeners are reset between tests.
  for (const code of ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'Space', 'KeyR']) {
    release(code);
  }
});

describe('KeyboardVehicleInput', () => {
  it('should map WASD and arrows to raw input', () => {
    const input = new KeyboardVehicleInput();
    press('KeyW');
    press('KeyA');
    press('Space');

    const raw = input.getRaw();
    expect(raw.forward).toBe(true);
    expect(raw.left).toBe(true);
    expect(raw.handbrake).toBe(true);
    expect(raw.backward).toBe(false);
  });

  it('should clear on release', () => {
    const input = new KeyboardVehicleInput();
    press('KeyW');
    release('KeyW');

    const raw = input.getRaw();
    expect(raw.forward).toBe(false);
  });

  it('should support arrow keys as aliases', () => {
    const input = new KeyboardVehicleInput();
    press('ArrowUp');
    press('ArrowLeft');

    const raw = input.getRaw();
    expect(raw.forward).toBe(true);
    expect(raw.left).toBe(true);
  });

  it('should ignore key repeat events', () => {
    const input = new KeyboardVehicleInput();
    press('KeyW');
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', repeat: true }));

    const raw = input.getRaw();
    expect(raw.forward).toBe(true);
  });

  it('should pulse the reset flag once', () => {
    const input = new KeyboardVehicleInput();
    press('KeyR');

    expect(input.getRaw().reset).toBe(true);
    expect(input.getRaw().reset).toBe(false);
  });

  it('should stop listening after dispose', () => {
    const input = new KeyboardVehicleInput();
    input.dispose();
    press('KeyW');

    const raw = input.getRaw();
    expect(raw.forward).toBe(false);
  });
});
