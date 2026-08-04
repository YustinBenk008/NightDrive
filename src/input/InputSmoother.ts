import type { RawVehicleInput, VehicleInputState } from './VehicleInputState';
import { ZERO_INPUT } from './VehicleInputState';
import { moveToward } from '../vehicle/VehicleMath';

/**
 * Smooths raw digital keyboard input into continuous analogue values
 * using `moveToward()` with configurable response / return speeds.
 *
 * This prevents jarring on-off snapping so the vehicle simulation receives
 * gradual steering, throttle, and brake transitions.
 */
export class InputSmoother {
  private state: VehicleInputState = { ...ZERO_INPUT };

  public update(
    raw: RawVehicleInput,
    dt: number,
    responseSpeed: number,
    returnSpeed: number,
    steeringResponseSpeed?: number,
    steeringReturnSpeed?: number,
  ): VehicleInputState {
    const steerResponse = steeringResponseSpeed ?? responseSpeed;
    const steerReturn = steeringReturnSpeed ?? returnSpeed;

    // ── Steering ──
    const steerTarget = (raw.right ? 1 : 0) - (raw.left ? 1 : 0);
    const steerStep = (steerTarget === 0 ? steerReturn : steerResponse) * dt;
    this.state = {
      ...this.state,
      steering: moveToward(this.state.steering, steerTarget, steerStep),
    };

    // ── Throttle ──
    const throttleTarget = raw.forward ? 1 : 0;
    const throttleStep = (throttleTarget === 0 ? returnSpeed : responseSpeed) * dt;
    this.state = {
      ...this.state,
      throttle: moveToward(this.state.throttle, throttleTarget, throttleStep),
    };

    // ── Brake ──
    const brakeTarget = raw.backward ? 1 : 0;
    const brakeStep = (brakeTarget === 0 ? returnSpeed : responseSpeed) * dt;
    this.state = {
      ...this.state,
      brake: moveToward(this.state.brake, brakeTarget, brakeStep),
    };

    // ── Discrete inputs (no smoothing needed) ──
    this.state = {
      ...this.state,
      handbrake: raw.handbrake,
      resetRequested: raw.reset,
    };

    return this.state;
  }

  public reset(): void {
    this.state = { ...ZERO_INPUT };
  }

  public getState(): VehicleInputState {
    return this.state;
  }
}
