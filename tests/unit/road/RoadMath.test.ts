import { describe, expect, it } from 'vitest';
import {
  computeArcLength,
  computeRightNormalXZ,
  computeSegmentBounds,
  computeTangent,
  distanceToSegmentXZ,
  endTangent,
  isOnRoad,
  sampleBezier,
  sampleSegmentCenterline,
  startTangent,
  tangentToYawQuaternion,
} from '@/road/RoadMath';
import type { RoadSegment } from '@/road/RoadSegment';

describe('RoadMath — Bézier sampling and tangents', () => {
  const straight = [
    { x: 0, y: 0, z: 0 },
    { x: 0, y: 0, z: 100 },
  ];

  const cubic = [
    { x: 0, y: 0, z: 0 },
    { x: 0, y: 0, z: 30 },
    { x: 30, y: 0, z: 60 },
    { x: 60, y: 0, z: 60 },
  ];

  it('evaluates exact endpoints at t=0 and t=1 and clamps out-of-range t', () => {
    expect(sampleBezier(cubic, 0)).toEqual(cubic[0]);
    expect(sampleBezier(cubic, 1)).toEqual(cubic[3]);
    expect(sampleBezier(cubic, -0.5)).toEqual(cubic[0]);
    expect(sampleBezier(cubic, 2)).toEqual(cubic[3]);
  });

  it('computes midpoint accurately on a straight segment', () => {
    const mid = sampleBezier(straight, 0.5);
    expect(mid.x).toBeCloseTo(0, 6);
    expect(mid.z).toBeCloseTo(50, 6);
  });

  it('computes start/end tangents pointing along P0->P1 and P2->P3', () => {
    const st = startTangent(cubic);
    expect(st.x).toBeCloseTo(0, 6);
    expect(st.z).toBeCloseTo(1, 6);

    const et = endTangent(cubic);
    expect(et.x).toBeCloseTo(1, 6);
    expect(et.z).toBeCloseTo(0, 6);

    const midTan = computeTangent(straight, 0.5);
    expect(midTan.x).toBeCloseTo(0, 6);
    expect(midTan.z).toBeCloseTo(1, 6);
  });

  it('computes arc length 0 for <2 points and realistic arc length for curves', () => {
    expect(computeArcLength([])).toBe(0);
    expect(computeArcLength([{ x: 1, y: 0, z: 2 }])).toBe(0);
    expect(computeArcLength(straight)).toBeCloseTo(100, 6);

    const chord = Math.hypot(60, 60);
    const arc = computeArcLength(cubic, 32);
    expect(arc).toBeGreaterThan(chord);
    expect(arc).toBeLessThan(chord * 1.25);
  });

  it('computes left-handed XZ right normals and yaw quaternions consistently', () => {
    const rightOfNorth = computeRightNormalXZ({ x: 0, y: 0, z: 1 });
    expect(rightOfNorth.x).toBeCloseTo(1, 6);
    expect(rightOfNorth.z).toBeCloseTo(0, 6);

    const rightOfEast = computeRightNormalXZ({ x: 1, y: 0, z: 0 });
    expect(rightOfEast.x).toBeCloseTo(0, 6);
    expect(rightOfEast.z).toBeCloseTo(-1, 6);

    const qNorth = tangentToYawQuaternion({ x: 0, y: 0, z: 1 });
    expect(qNorth.y).toBeCloseTo(0, 6);
    expect(qNorth.w).toBeCloseTo(1, 6);

    const qEast = tangentToYawQuaternion({ x: 1, y: 0, z: 0 });
    expect(qEast.y).toBeCloseTo(Math.SQRT1_2, 6);
    expect(qEast.w).toBeCloseTo(Math.SQRT1_2, 6);
  });

  it('tests road occupancy, segment distance, bounds, and centerline sampling', () => {
    const seg: RoadSegment = {
      id: 0,
      type: 'curve',
      controlPoints: cubic,
      width: 8,
      length: computeArcLength(cubic, 32),
      startPoint: cubic[0]!,
      endPoint: cubic[3]!,
      startTangent: startTangent(cubic),
      endTangent: endTangent(cubic),
      markingMode: 'centerline_dashed',
      surface: 'asphalt',
    };

    expect(sampleSegmentCenterline(seg, 8)).toHaveLength(9);
    const bounds = computeSegmentBounds(seg);
    expect(bounds.minX).toBe(-4);
    expect(bounds.maxX).toBe(64);

    const mid = sampleBezier(cubic, 0.5);
    expect(distanceToSegmentXZ(mid.x, mid.z, seg)).toBeLessThan(0.5);
    expect(isOnRoad(mid.x, mid.z, [seg], 0)).toBe(true);
    expect(isOnRoad(200, 200, [seg], 1)).toBe(false);
  });
});
