import { describe, it, expect } from 'vitest';
import { PhysicsStepController } from '@/physics/PhysicsStepController';

describe('PhysicsStepController', () => {
  const dt = 1 / 60;
  const maxSteps = 8;
  const maxAcc = 0.25;

  it('should execute exactly one step at 60 FPS', () => {
    const ctrl = new PhysicsStepController(dt, maxSteps, maxAcc);
    let steps = 0;
    const result = ctrl.advance(dt, () => steps++);
    expect(result.stepsExecuted).toBe(1);
    expect(steps).toBe(1);
  });

  it('should accumulate partial frame and execute later', () => {
    const ctrl = new PhysicsStepController(dt, maxSteps, maxAcc);
    let count = 0;
    ctrl.advance(dt * 0.5, () => {
      count++;
    });
    expect(count).toBe(0);
    ctrl.advance(dt * 0.5, () => {
      count++;
    });
    expect(count).toBe(1);
  });

  it('should execute multiple substeps for long delta', () => {
    const ctrl = new PhysicsStepController(dt, maxSteps, maxAcc);
    let count = 0;
    const result = ctrl.advance(dt * 4, () => {
      count++;
    });
    expect(result.stepsExecuted).toBe(4);
    expect(count).toBe(4);
  });

  it('should provide the fixed timestep to every substep regardless of frame rate', () => {
    for (const frameDelta of [1 / 30, 1 / 60, 1 / 120]) {
      const ctrl = new PhysicsStepController(dt, maxSteps, maxAcc);
      const received: number[] = [];

      for (let frame = 0; frame < 120; frame++) {
        ctrl.advance(frameDelta, (stepDt) => received.push(stepDt));
      }

      expect(received.length).toBeGreaterThan(0);
      expect(received.every((stepDt) => stepDt === dt)).toBe(true);
    }
  });

  it('should cap substeps at maxSubSteps', () => {
    const ctrl = new PhysicsStepController(dt, 3, maxAcc);
    const result = ctrl.advance(dt * 10, () => {});
    expect(result.stepsExecuted).toBe(3);
    expect(result.droppedTime).toBeGreaterThan(0);
  });

  it('should cap delta to maxAccumulatedTime', () => {
    const ctrl = new PhysicsStepController(dt, maxSteps, maxAcc);
    const result = ctrl.advance(1.0, () => {});
    expect(result.stepsExecuted).toBeLessThanOrEqual(maxSteps);
    expect(result.droppedTime).toBeGreaterThan(0);
  });

  it('should handle zero delta', () => {
    const ctrl = new PhysicsStepController(dt, maxSteps, maxAcc);
    const result = ctrl.advance(0, () => {});
    expect(result.stepsExecuted).toBe(0);
  });

  it('should handle negative delta', () => {
    const ctrl = new PhysicsStepController(dt, maxSteps, maxAcc);
    const result = ctrl.advance(-0.1, () => {});
    expect(result.stepsExecuted).toBe(0);
  });

  it('should produce interpolation alpha between 0 and 1', () => {
    const ctrl = new PhysicsStepController(dt, maxSteps, maxAcc);
    const result = ctrl.advance(dt * 1.5, () => {});
    expect(result.interpolationAlpha).toBeGreaterThanOrEqual(0);
    expect(result.interpolationAlpha).toBeLessThanOrEqual(1);
  });

  it('should reset accumulator and dropped time', () => {
    const ctrl = new PhysicsStepController(dt, maxSteps, maxAcc);
    ctrl.advance(1.0, () => {});
    ctrl.reset();
    expect(ctrl.getAccumulator()).toBe(0);
    expect(ctrl.getDroppedTime()).toBe(0);
  });
});
