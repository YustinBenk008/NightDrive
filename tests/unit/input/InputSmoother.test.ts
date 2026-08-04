import { describe, it, expect } from 'vitest';
import { InputSmoother } from '@/input/InputSmoother';
import type { RawVehicleInput } from '@/input/VehicleInputState';
import { ZERO_INPUT } from '@/input/VehicleInputState';

const NO_INPUT: RawVehicleInput = {
  forward: false,
  backward: false,
  left: false,
  right: false,
  handbrake: false,
  reset: false,
};

describe('InputSmoother', () => {
  it('should start at zero input', () => {
    const s = new InputSmoother();
    expect(s.getState()).toEqual(ZERO_INPUT);
  });

  it('should ramp throttle toward the target with response speed', () => {
    const s = new InputSmoother();
    const st = s.update({ ...NO_INPUT, forward: true }, 0.1, 5, 3);
    expect(st.throttle).toBeCloseTo(0.5, 6);
  });

  it('should return toward zero with return speed on release', () => {
    const s = new InputSmoother();
    s.update({ ...NO_INPUT, forward: true }, 0.2, 10, 10);
    const full = s.getState();
    expect(full.throttle).toBeCloseTo(1, 6);

    const released = s.update(NO_INPUT, 0.1, 10, 4);
    expect(released.throttle).toBeCloseTo(0.6, 6);
  });

  it('should combine steering from left and right inputs', () => {
    const s = new InputSmoother();
    const st = s.update({ ...NO_INPUT, left: true }, 1, 2, 2);
    expect(st.steering).toBeCloseTo(-1, 6);
  });

  it('should use a dedicated steering response speed when provided', () => {
    const s = new InputSmoother();
    // throttle/brake respond at 5/s but steering at 1/s: after 0.5s
    // steering has only reached 0.5 while throttle is at 1.
    const st = s.update({ ...NO_INPUT, forward: true, right: true }, 0.5, 5, 5, 1, 1);
    expect(st.steering).toBeCloseTo(0.5, 6);
    expect(st.throttle).toBeCloseTo(1, 6);
  });

  it('should use a dedicated steering return speed on release', () => {
    const s = new InputSmoother();
    s.update({ ...NO_INPUT, right: true }, 0.4, 5, 5, 10, 1);
    expect(s.getState().steering).toBeCloseTo(1, 6);

    // Released: returns at 1/s, so after 0.5s it has dropped to 0.5.
    const released = s.update(NO_INPUT, 0.5, 5, 5, 10, 1);
    expect(released.steering).toBeCloseTo(0.5, 6);
  });

  it('should pass handbrake through unchanged', () => {
    const s = new InputSmoother();
    const st = s.update({ ...NO_INPUT, handbrake: true }, 0, 0, 0);
    expect(st.handbrake).toBe(true);
  });

  it('should reset to zero input', () => {
    const s = new InputSmoother();
    s.update({ ...NO_INPUT, forward: true }, 1, 10, 10);
    s.reset();
    expect(s.getState()).toEqual(ZERO_INPUT);
  });
});
