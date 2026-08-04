import { describe, it, expect } from 'vitest';
import { defaultCabinConfig } from '@/config/cabinConfig';
import type { CabinConfig, CabinAnchors } from '@/config/cabinConfig';

/**
 * Data-contract tests for the 16 cabin anchors.
 *
 * These run in jsdom (no WebGL) and verify:
 *  1. Every anchor name from CabinAnchors is present and unique.
 *  2. Each coordinate (x, y, z) is finite.
 *  3. Positions fall within broad sedan bounds based on cabin dimensions
 *     (width 1.55 → x ∈ ±0.8, height 1.1 → y ∈ 0..1.2, length 3.1 → z ∈ ±1.6).
 *  4. The union type covers exactly 16 names.
 */

/** All 16 anchor names declared in the CabinAnchors interface. */
type CabinAnchorName = keyof CabinAnchors;

const ALL_ANCHOR_NAMES: CabinAnchorName[] = [
  'driverCamera',
  'steeringWheel',
  'speedometer',
  'tachometer',
  'radio',
  'digitalClock',
  'centerMirror',
  'leftMirror',
  'rightMirror',
  'note',
  'map',
  'dogFigurine',
  'gearLever',
  'handbrake',
  'passengerSeat',
  'rearSeats',
];

// Bounds derived from cabin dimensions (1.55 × 1.1 × 3.1).
const HALF_WIDTH = 0.8;
const MIN_Y = 0;
const MAX_Y = 1.2;
const HALF_LENGTH = 1.6;

describe('CabinAnchorPoints data contract', () => {
  const config: CabinConfig = defaultCabinConfig;

  it('has exactly 16 anchor names', () => {
    const names = Object.keys(config.anchors) as CabinAnchorName[];
    expect(names).toHaveLength(16);
  });

  it('includes every expected anchor name (no missing, no extras)', () => {
    const names = Object.keys(config.anchors).sort();
    const expected = [...ALL_ANCHOR_NAMES].sort();
    expect(names).toEqual(expected);
  });

  it('has no duplicate names in the expected list', () => {
    const unique = new Set(ALL_ANCHOR_NAMES);
    expect(unique.size).toBe(ALL_ANCHOR_NAMES.length);
  });

  it('all anchor positions have finite x, y, z', () => {
    for (const name of ALL_ANCHOR_NAMES) {
      const { position } = config.anchors[name]!;
      expect(Number.isFinite(position.x), `${name}.position.x should be finite`).toBe(true);
      expect(Number.isFinite(position.y), `${name}.position.y should be finite`).toBe(true);
      expect(Number.isFinite(position.z), `${name}.position.z should be finite`).toBe(true);
    }
  });

  it('all anchor positions have finite rotation quaternion (x, y, z, w)', () => {
    for (const name of ALL_ANCHOR_NAMES) {
      const { rotation } = config.anchors[name]!;
      expect(Number.isFinite(rotation.x), `${name}.rotation.x should be finite`).toBe(true);
      expect(Number.isFinite(rotation.y), `${name}.rotation.y should be finite`).toBe(true);
      expect(Number.isFinite(rotation.z), `${name}.rotation.z should be finite`).toBe(true);
      expect(Number.isFinite(rotation.w), `${name}.rotation.w should be finite`).toBe(true);
    }
  });

  it('all x positions fall within ±0.8 (half cabin width)', () => {
    for (const name of ALL_ANCHOR_NAMES) {
      const x = config.anchors[name]!.position.x;
      expect(Math.abs(x)).toBeLessThanOrEqual(HALF_WIDTH);
    }
  });

  it('all y positions fall within [0, 1.2] (cabin height)', () => {
    for (const name of ALL_ANCHOR_NAMES) {
      const y = config.anchors[name]!.position.y;
      expect(y).toBeGreaterThanOrEqual(MIN_Y);
      expect(y).toBeLessThanOrEqual(MAX_Y);
    }
  });

  it('all z positions fall within ±1.6 (half cabin length)', () => {
    for (const name of ALL_ANCHOR_NAMES) {
      const z = config.anchors[name]!.position.z;
      expect(Math.abs(z)).toBeLessThanOrEqual(HALF_LENGTH);
    }
  });

  it('each anchor name is a unique key in the config', () => {
    const seen = new Set<string>();
    for (const name of ALL_ANCHOR_NAMES) {
      expect(seen.has(name), `duplicate anchor name: ${name}`).toBe(false);
      seen.add(name);
    }
  });

  it('driverCamera anchor is positioned at a plausible driver-seat location', () => {
    const cam = config.anchors.driverCamera!;
    // Driver sits left-of-centre, at head height, behind the dashboard.
    expect(cam.position.x).toBeLessThan(0); // left side
    expect(cam.position.y).toBeGreaterThan(0.5); // head height
    expect(cam.position.z).toBeGreaterThan(0); // in front of centre
  });

  it('steeringWheel anchor is in front of and below driverCamera', () => {
    const cam = config.anchors.driverCamera!;
    const wheel = config.anchors.steeringWheel!;
    expect(wheel.position.z).toBeGreaterThan(cam.position.z); // forward
    expect(wheel.position.y).toBeLessThan(cam.position.y); // lower
  });
});
