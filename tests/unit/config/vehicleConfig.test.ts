import { describe, it, expect } from 'vitest';
import { defaultVehicleConfig, validateVehicleConfig, makeWheel } from '@/config/vehicleConfig';
import type { VehicleConfig } from '@/config/vehicleConfig';

function configWith(overrides: Partial<VehicleConfig>): VehicleConfig {
  return {
    ...defaultVehicleConfig,
    ...overrides,
    body: { ...defaultVehicleConfig.body, ...overrides.body },
  };
}

describe('defaultVehicleConfig', () => {
  it('should pass validation', () => {
    expect(() => validateVehicleConfig(defaultVehicleConfig)).not.toThrow();
  });

  it('should keep the centre of mass low for stability', () => {
    expect(defaultVehicleConfig.body.centerOfMassOffset.y).toBeLessThan(-0.3);
  });

  it('should define four wheels with the expected roles', () => {
    const wheels = defaultVehicleConfig.wheels;
    expect(wheels).toHaveLength(4);
    const steered = wheels.filter((w) => w.steered);
    const driven = wheels.filter((w) => w.driven);
    const handbrake = wheels.filter((w) => w.handbrake);
    expect(steered).toHaveLength(2);
    expect(steered.every((w) => w.id.startsWith('front'))).toBe(true);
    expect(driven).toHaveLength(2);
    expect(driven.every((w) => w.id.startsWith('rear'))).toBe(true);
    expect(handbrake).toHaveLength(2);
  });

  it('should tune suspension per axle (front firmer, rear more rebound damping)', () => {
    const wheels = defaultVehicleConfig.wheels;
    const front = wheels.find((w) => w.id === 'front-left')!;
    const rear = wheels.find((w) => w.id === 'rear-left')!;
    expect(front.springStrength).toBeGreaterThan(rear.springStrength);
    expect(rear.dampingRelaxation).toBeGreaterThan(rear.dampingCompression);
    expect(front.lateralGrip).toBeGreaterThan(rear.lateralGrip);
  });

  it('should bias braking toward the front axle', () => {
    expect(defaultVehicleConfig.brakeBiasFront).toBeGreaterThan(0.5);
    expect(defaultVehicleConfig.brakeBiasFront).toBeLessThanOrEqual(1);
  });
});

describe('validateVehicleConfig', () => {
  it('should reject a missing wheel', () => {
    expect(() =>
      validateVehicleConfig(configWith({ wheels: defaultVehicleConfig.wheels.slice(0, 3) })),
    ).toThrow(/4 wheels/);
  });

  it('should reject an invalid wheel id', () => {
    const wheels = defaultVehicleConfig.wheels.map((w) =>
      w.id === 'front-left' ? ({ ...w, id: 'middle-left' } as unknown as typeof w) : w,
    );
    expect(() => validateVehicleConfig(configWith({ wheels }))).toThrow(/invalid wheel id/);
  });

  it('should reject a high centre of mass', () => {
    expect(() =>
      validateVehicleConfig(
        configWith({
          body: { ...defaultVehicleConfig.body, centerOfMassOffset: { x: 0, y: 0, z: 0 } },
        }),
      ),
    ).toThrow(/centre of mass/);
  });

  it('should reject an out-of-range brake bias', () => {
    expect(() => validateVehicleConfig(configWith({ brakeBiasFront: 1.5 }))).toThrow(
      /brakeBiasFront/,
    );
    expect(() => validateVehicleConfig(configWith({ brakeBiasFront: -0.1 }))).toThrow(
      /brakeBiasFront/,
    );
  });

  it('should reject non-positive force limits', () => {
    expect(() => validateVehicleConfig(configWith({ maxSuspensionForce: 0 }))).toThrow(
      /maxSuspensionForce/,
    );
    expect(() => validateVehicleConfig(configWith({ maxAngularSpeed: -1 }))).toThrow(
      /maxAngularSpeed/,
    );
  });

  it('should reject non-positive spring stiffness', () => {
    const wheels = defaultVehicleConfig.wheels.map((w) =>
      w.id === 'rear-left' ? { ...w, springStrength: 0 } : w,
    );
    expect(() => validateVehicleConfig(configWith({ wheels }))).toThrow(/springStrength/);
  });
});

describe('makeWheel', () => {
  it('should fill id and anchor automatically and merge overrides', () => {
    const w = makeWheel('front-left', -0.78, 1.3, { springStrength: 999 });
    expect(w.id).toBe('front-left');
    expect(w.anchor).toEqual({ x: -0.78, y: -0.3, z: 1.3 });
    expect(w.springStrength).toBe(999);
    expect(w.driven).toBe(false);
  });
});
