import { describe, it, expect } from 'vitest';
import { selectNextDeliveryTarget } from '@/gameplay/DeliveryPlanner';
import { defaultProceduralRoadConfig, generateRoadNetwork } from '@/road';

describe('DeliveryPlanner', () => {
  it('selects an unvisited segment within the preferred distance band deterministically', () => {
    const network = generateRoadNetwork({
      ...defaultProceduralRoadConfig,
      seed: 1337,
      maxSegments: 45,
    });
    const visited = new Set<number>([network.originId]);

    const t1 = selectNextDeliveryTarget({
      network,
      fromPosition: { x: 0, y: 0, z: -5 },
      visitedSegmentIds: visited,
      deliveryNumber: 1,
      minDistanceMeters: 140,
      maxDistanceMeters: 420,
    });
    const t2 = selectNextDeliveryTarget({
      network,
      fromPosition: { x: 0, y: 0, z: -5 },
      visitedSegmentIds: visited,
      deliveryNumber: 1,
      minDistanceMeters: 140,
      maxDistanceMeters: 420,
    });

    expect(t1).not.toBeNull();
    expect(t1).toEqual(t2);
    expect(t1!.id).toBe(1);
    expect(t1!.segmentId).not.toBe(network.originId);
    expect(t1!.distanceFromOrigin).toBeGreaterThanOrEqual(140);
    expect(t1!.distanceFromOrigin).toBeLessThanOrEqual(420);
    expect(t1!.label.length).toBeGreaterThan(0);
  });

  it('avoids previously visited segments when other candidates exist', () => {
    const network = generateRoadNetwork({
      ...defaultProceduralRoadConfig,
      seed: 2026,
      maxSegments: 45,
    });
    const visited = new Set<number>([network.originId]);

    const first = selectNextDeliveryTarget({
      network,
      fromPosition: { x: 0, y: 0, z: 0 },
      visitedSegmentIds: visited,
      deliveryNumber: 1,
      minDistanceMeters: 100,
      maxDistanceMeters: 400,
    });
    expect(first).not.toBeNull();
    visited.add(first!.segmentId);

    const second = selectNextDeliveryTarget({
      network,
      fromPosition: { x: 0, y: 0, z: 0 },
      visitedSegmentIds: visited,
      deliveryNumber: 2,
      minDistanceMeters: 100,
      maxDistanceMeters: 400,
    });
    expect(second).not.toBeNull();
    expect(second!.segmentId).not.toBe(first!.segmentId);
    expect(second!.label).not.toBe(first!.label);
  });

  it('falls back gracefully on tiny networks outside the distance band', () => {
    const tiny = generateRoadNetwork({
      ...defaultProceduralRoadConfig,
      seed: 7,
      maxSegments: 3,
    });
    const target = selectNextDeliveryTarget({
      network: tiny,
      fromPosition: { x: 0, y: 0, z: 0 },
      visitedSegmentIds: new Set<number>([tiny.originId]),
      deliveryNumber: 1,
      minDistanceMeters: 500,
      maxDistanceMeters: 900,
    });
    expect(target).not.toBeNull();
    expect(target!.segmentId).not.toBe(tiny.originId);
  });
});
