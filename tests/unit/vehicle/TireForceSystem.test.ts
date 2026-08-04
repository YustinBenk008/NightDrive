import { describe, it, expect } from 'vitest';
import { computeTireForces } from '@/vehicle/TireForceSystem';

const PARAMS = {
  longitudinalGrip: 1.5,
  lateralGrip: 2.0,
  frictionMultiplier: 1.0,
  lateralStiffness: 1.5,
};
const LOAD = 3000;

describe('computeTireForces', () => {
  it('should clamp longitudinal force to the grip limit', () => {
    const out = computeTireForces(PARAMS, {
      load: LOAD,
      longitudinalForce: 100000,
      forwardSpeed: 10,
      lateralVelocity: 0,
    });
    expect(out.longitudinal).toBeCloseTo(LOAD * PARAMS.longitudinalGrip, 6);
    expect(out.longitudinalSlip).toBeCloseTo(1, 6);
  });

  it('should apply zero lateral force with no lateral slip', () => {
    const out = computeTireForces(PARAMS, {
      load: LOAD,
      longitudinalForce: 0,
      forwardSpeed: 10,
      lateralVelocity: 0,
    });
    expect(out.lateral).toBeCloseTo(0, 6);
  });

  it('should produce lateral force opposing lateral slip', () => {
    const out = computeTireForces(PARAMS, {
      load: LOAD,
      longitudinalForce: 0,
      forwardSpeed: 10,
      lateralVelocity: 2,
    });
    expect(out.lateral).toBeLessThan(0);
    // Saturating (tanh) model: F = -maxLateral · tanh(stiffness · slip).
    const expected = LOAD * PARAMS.lateralGrip * Math.tanh(PARAMS.lateralStiffness * (2 / 10));
    expect(Math.abs(out.lateral)).toBeCloseTo(expected, 6);
  });

  it('should stay near the linear grip zone for small slips', () => {
    const out = computeTireForces(PARAMS, {
      load: LOAD,
      longitudinalForce: 0,
      forwardSpeed: 10,
      lateralVelocity: 0.1,
    });
    const linear = (0.1 / 10) * LOAD * PARAMS.lateralGrip * PARAMS.lateralStiffness;
    // tanh(x) ≈ x for small x, so the force should be close to linear.
    expect(Math.abs(out.lateral)).toBeCloseTo(linear, 1);
  });

  it('should asymptotically reach (but never exceed) the grip limit at high slip', () => {
    const out = computeTireForces(PARAMS, {
      load: LOAD,
      longitudinalForce: 0,
      forwardSpeed: 10,
      lateralVelocity: 100,
    });
    const maxLateral = LOAD * PARAMS.lateralGrip;
    expect(Math.abs(out.lateral)).toBeCloseTo(maxLateral, 4);
    expect(Math.abs(out.lateral)).toBeLessThan(maxLateral);
  });

  it('should cap lateral force at the lateral grip limit', () => {
    const out = computeTireForces(PARAMS, {
      load: LOAD,
      longitudinalForce: 0,
      forwardSpeed: 10,
      lateralVelocity: 100,
    });
    expect(Math.abs(out.lateral)).toBeLessThanOrEqual(LOAD * PARAMS.lateralGrip + 1e-6);
  });

  it('should scale down both components when the friction budget is exceeded', () => {
    const out = computeTireForces(PARAMS, {
      load: LOAD,
      longitudinalForce: LOAD * PARAMS.longitudinalGrip,
      forwardSpeed: 10,
      lateralVelocity: 10, // saturated lateral demand too
    });
    const longNorm = out.longitudinal / (LOAD * PARAMS.longitudinalGrip);
    const latNorm = out.lateral / (LOAD * PARAMS.lateralGrip);
    const budget = longNorm * longNorm + latNorm * latNorm;
    expect(budget).toBeLessThanOrEqual(1 + 1e-6);
  });

  it('should report longitudinal slip for telemetry', () => {
    const out = computeTireForces(PARAMS, {
      load: LOAD,
      longitudinalForce: 0,
      forwardSpeed: 10,
      lateralVelocity: 0,
    });
    expect(out.longitudinalSlip).toBeCloseTo(0, 6);
  });
});
