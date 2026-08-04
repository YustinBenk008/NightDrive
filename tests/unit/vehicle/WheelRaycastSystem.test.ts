import { describe, it, expect } from 'vitest';
import { castWheelRay } from '@/vehicle/WheelRaycastSystem';
import type { RayHit } from '@/vehicle/WheelRaycastSystem';

const ANCHOR = { x: 0, y: 1, z: 0 };
const DOWN = { x: 0, y: -1, z: 0 };
const REST = 0.25;
const TRAVEL = 0.2;
const RADIUS = 0.32;

function flatGround(
  distanceFromAnchor: number,
): (
  o: { x: number; y: number; z: number },
  d: { x: number; y: number; z: number },
  maxToi: number,
) => RayHit {
  return (_o, _d, maxToi) => {
    if (distanceFromAnchor <= maxToi) {
      return {
        hit: true,
        timeOfImpact: distanceFromAnchor,
        normal: { x: 0, y: 1, z: 0 },
      };
    }
    return { hit: false, timeOfImpact: maxToi, normal: { x: 0, y: 1, z: 0 } };
  };
}

describe('castWheelRay', () => {
  it('should report zero compression when the wheel just touches', () => {
    // Tyre bottom rests at anchor + rest + radius.
    const out = castWheelRay(
      {
        anchorWorld: ANCHOR,
        down: DOWN,
        restLength: REST,
        travel: TRAVEL,
        radius: RADIUS,
      },
      flatGround(REST + RADIUS),
    );
    expect(out.contact).toBe(true);
    expect(out.compression).toBeCloseTo(0, 6);
  });

  it('should report full compression at the travel limit', () => {
    const out = castWheelRay(
      {
        anchorWorld: ANCHOR,
        down: DOWN,
        restLength: REST,
        travel: TRAVEL,
        radius: RADIUS,
      },
      flatGround(REST + RADIUS - TRAVEL),
    );
    expect(out.contact).toBe(true);
    expect(out.compression).toBeCloseTo(1, 6);
  });

  it('should interpolate compression between the limits', () => {
    const out = castWheelRay(
      {
        anchorWorld: ANCHOR,
        down: DOWN,
        restLength: REST,
        travel: TRAVEL,
        radius: RADIUS,
      },
      flatGround(REST + RADIUS - TRAVEL / 2),
    );
    expect(out.contact).toBe(true);
    expect(out.compression).toBeCloseTo(0.5, 6);
  });

  it('should report no contact when the ground is out of reach', () => {
    const out = castWheelRay(
      {
        anchorWorld: ANCHOR,
        down: DOWN,
        restLength: REST,
        travel: TRAVEL,
        radius: RADIUS,
      },
      flatGround(REST + RADIUS + 10),
    );
    expect(out.contact).toBe(false);
    expect(out.compression).toBe(0);
  });

  it('should place the contact point at the hit location', () => {
    const distance = REST + RADIUS - TRAVEL / 2;
    const out = castWheelRay(
      {
        anchorWorld: ANCHOR,
        down: DOWN,
        restLength: REST,
        travel: TRAVEL,
        radius: RADIUS,
      },
      flatGround(distance),
    );
    expect(out.contactPoint.y).toBeCloseTo(ANCHOR.y - distance, 6);
  });
});
