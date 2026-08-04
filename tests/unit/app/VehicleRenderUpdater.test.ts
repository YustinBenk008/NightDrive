import { beforeAll, describe, expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import RAPIER from '@dimforge/rapier3d-compat';
import type { PhysicsStepResult } from '@/physics/PhysicsStepController';
import { updateVehicleRenderVisuals } from '@/app/VehicleRenderUpdater';
import { VehicleController } from '@/vehicle/VehicleController';
import type { WheelStateData } from '@/vehicle/WheelState';

let initialized = false;

async function ensureRapier(): Promise<void> {
  if (!initialized) {
    await RAPIER.init();
    initialized = true;
  }
}

function frame(interpolationAlpha: number): PhysicsStepResult {
  return {
    stepsExecuted: 0,
    interpolationAlpha,
    droppedTime: 0,
    accumulator: interpolationAlpha / 60,
  };
}

describe('updateVehicleRenderVisuals', () => {
  beforeAll(ensureRapier);

  it('updates interpolation and wheel visuals on consecutive zero-step frames', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    const vehicle = new VehicleController(world, scene);
    const wheelUpdates: (readonly WheelStateData[])[] = [];
    const wheelVisuals = {
      update(states: readonly WheelStateData[]): void {
        wheelUpdates.push(states);
      },
    };

    try {
      vehicle.captureAfterStep();
      vehicle.getBody().setTranslation({ x: 2, y: 1.5, z: -5 }, true);
      vehicle.captureAfterStep();

      updateVehicleRenderVisuals(vehicle, wheelVisuals, frame(0.25));
      expect(vehicle.getVisualTransform().position.x).toBeCloseTo(0.5, 6);

      updateVehicleRenderVisuals(vehicle, wheelVisuals, frame(0.75));
      expect(vehicle.getVisualTransform().position.x).toBeCloseTo(1.5, 6);
      expect(wheelUpdates).toEqual([vehicle.getWheelStates(), vehicle.getWheelStates()]);
    } finally {
      vehicle.dispose();
      scene.dispose();
      engine.dispose();
    }
  });
});
