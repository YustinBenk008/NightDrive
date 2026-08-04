import type { VehicleInputState } from './VehicleInputState';
import { KeyboardVehicleInput } from './KeyboardVehicleInput';
import { InputSmoother } from './InputSmoother';

/**
 * Top-level input orchestrator.
 *
 * Each frame:
 *   1. Poll raw keyboard state.
 *   2. Feed it through the smoother to get analogue-style values.
 *   3. Return the final `VehicleInputState` the vehicle simulation consumes.
 *
 * Implements `IDisposable` so the keyboard listeners can be cleaned up.
 */
export interface IDisposable {
  dispose(): void;
}

export class InputManager implements IDisposable {
  private readonly keyboard: KeyboardVehicleInput;
  private readonly smoother: InputSmoother;
  private readonly responseSpeed: number;
  private readonly returnSpeed: number;
  private readonly steeringResponseSpeed: number;
  private readonly steeringReturnSpeed: number;

  constructor(
    responseSpeed: number,
    returnSpeed: number,
    steeringResponseSpeed?: number,
    steeringReturnSpeed?: number,
  ) {
    this.responseSpeed = responseSpeed;
    this.returnSpeed = returnSpeed;
    this.steeringResponseSpeed = steeringResponseSpeed ?? responseSpeed;
    this.steeringReturnSpeed = steeringReturnSpeed ?? returnSpeed;
    this.keyboard = new KeyboardVehicleInput();
    this.smoother = new InputSmoother();
  }

  /** Poll current keyboard state, smooth, and return the result. */
  public update(dt: number): VehicleInputState {
    const raw = this.keyboard.getRaw();
    return this.smoother.update(
      raw,
      dt,
      this.responseSpeed,
      this.returnSpeed,
      this.steeringResponseSpeed,
      this.steeringReturnSpeed,
    );
  }

  /** Reset all internal state (e.g. on car reset). */
  public reset(): void {
    this.smoother.reset();
  }

  /** Clean up DOM event listeners. */
  public dispose(): void {
    this.keyboard.dispose();
  }
}
