import type { PhysicsStepResult } from '@/physics/PhysicsStepController';
import type { WheelStateData } from '@/vehicle/WheelState';

export interface InterpolatedVehicleVisual {
  applyInterpolation(alpha: number): void;
  getWheelStates(): readonly WheelStateData[];
}

export interface VehicleWheelVisualUpdater {
  update(states: readonly WheelStateData[]): void;
}

/** Synchronizes visual interpolation after every physics advance, including zero-step frames. */
export function updateVehicleRenderVisuals(
  vehicle: InterpolatedVehicleVisual,
  wheelVisuals: VehicleWheelVisualUpdater | null,
  physicsResult: PhysicsStepResult,
): void {
  vehicle.applyInterpolation(physicsResult.interpolationAlpha);
  wheelVisuals?.update(vehicle.getWheelStates());
}
