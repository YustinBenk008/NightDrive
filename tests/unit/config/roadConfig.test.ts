import { describe, expect, it } from 'vitest';
import { defaultRoadNetwork, roadHalfExtents, ROAD_THICKNESS } from '@/config/roadConfig';
import type { RoadSegment } from '@/config/roadConfig';

describe('roadConfig road network', () => {
  it('defines a main drag with cross streets and side roads', () => {
    expect(defaultRoadNetwork.length).toBeGreaterThanOrEqual(3);
    const axes = defaultRoadNetwork.map((r) => r.axis);
    expect(axes).toContain('z');
    expect(axes).toContain('x');
  });

  it('keeps every segment inside the ground footprint', () => {
    // Ground is 600x600 centred at origin.
    for (const r of defaultRoadNetwork) {
      const extent = r.length / 2 + r.width / 2;
      expect(Math.abs(r.x) + extent).toBeLessThanOrEqual(300);
      expect(Math.abs(r.z) + extent).toBeLessThanOrEqual(300);
    }
  });

  it('computes matching cuboid half extents for each axis', () => {
    const alongZ: RoadSegment = { x: 0, z: 0, width: 8, length: 500, axis: 'z' };
    const half = roadHalfExtents(alongZ);
    expect(half).toEqual({ x: 4, y: ROAD_THICKNESS / 2, z: 250 });

    const alongX: RoadSegment = { x: 10, z: 20, width: 8, length: 200, axis: 'x' };
    expect(roadHalfExtents(alongX)).toEqual({ x: 100, y: ROAD_THICKNESS / 2, z: 4 });
  });

  it('keeps segments in the network covered by colliders of positive size', () => {
    for (const r of defaultRoadNetwork) {
      const half = roadHalfExtents(r);
      expect(half.x).toBeGreaterThan(0);
      expect(half.y).toBeGreaterThan(0);
      expect(half.z).toBeGreaterThan(0);
    }
  });
});
