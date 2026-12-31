import { describe, expect, it } from 'vitest';
import { createSeededRng, generateRoadNetwork } from '@/road/RoadGenerator';
import { isOnRoad } from '@/road/RoadMath';
import { defaultProceduralRoadConfig, validateProceduralRoadConfig } from '@/road/RoadSegment';

describe('RoadGenerator — deterministic procedural road network', () => {
  it('produces bit-for-bit identical output for identical seeds', () => {
    const a = generateRoadNetwork({ ...defaultProceduralRoadConfig, seed: 12345, maxSegments: 40 });
    const b = generateRoadNetwork({ ...defaultProceduralRoadConfig, seed: 12345, maxSegments: 40 });

    expect(a.generationOrder).toEqual(b.generationOrder);
    expect(a.segments.size).toBe(b.segments.size);
    expect(a.bounds).toEqual(b.bounds);
    for (const id of a.generationOrder) {
      expect(a.segments.get(id)).toEqual(b.segments.get(id));
    }
  });

  it('produces different layouts for different seeds', () => {
    const a = generateRoadNetwork({ ...defaultProceduralRoadConfig, seed: 101, maxSegments: 30 });
    const b = generateRoadNetwork({ ...defaultProceduralRoadConfig, seed: 202, maxSegments: 30 });

    const lastA = a.segments.get(a.generationOrder[a.generationOrder.length - 1]!)!;
    const lastB = b.segments.get(b.generationOrder[b.generationOrder.length - 1]!)!;
    const sameEnd =
      Math.abs(lastA.endPoint.x - lastB.endPoint.x) < 1e-4 &&
      Math.abs(lastA.endPoint.z - lastB.endPoint.z) < 1e-4;
    expect(sameEnd).toBe(false);
  });

  it('always spawns the default vehicle position (0, *, -5) on the straight +Z origin runway', () => {
    const network = generateRoadNetwork({ ...defaultProceduralRoadConfig, maxSegments: 20 });
    const origin = network.segments.get(network.originId)!;
    expect(origin.type).toBe('straight');
    expect(origin.startTangent.x).toBeCloseTo(0, 6);
    expect(origin.startTangent.z).toBeCloseTo(1, 6);
    expect(isOnRoad(0, -5, [origin], 0)).toBe(true);
    expect(isOnRoad(0, 20, [origin], 0)).toBe(true);
  });

  it('respects maxSegments, roadWidth, and produces straights, curves, and junctions', () => {
    const network = generateRoadNetwork({
      ...defaultProceduralRoadConfig,
      seed: 0x5eed,
      maxSegments: 80,
    });

    expect(network.segments.size).toBe(80);
    expect(network.generationOrder).toHaveLength(80);

    let hasStraight = false;
    let hasCurve = false;
    let hasJunction = false;

    for (const seg of network.segments.values()) {
      expect(seg.width).toBe(defaultProceduralRoadConfig.roadWidth);
      expect(seg.length).toBeGreaterThan(0);
      expect(Number.isFinite(seg.startPoint.x)).toBe(true);
      expect(Number.isFinite(seg.endPoint.z)).toBe(true);
      if (seg.type === 'straight') hasStraight = true;
      if (seg.type === 'curve') {
        hasCurve = true;
        expect(seg.controlPoints).toHaveLength(4);
        // Curve turn angle must stay within configured [curveAngleMin, curveAngleMax].
        const dot = Math.min(
          1,
          Math.max(
            -1,
            seg.startTangent.x * seg.endTangent.x + seg.startTangent.z * seg.endTangent.z,
          ),
        );
        const turnAngle = Math.acos(dot);
        expect(turnAngle).toBeGreaterThanOrEqual(defaultProceduralRoadConfig.curveAngleMin - 0.02);
        expect(turnAngle).toBeLessThanOrEqual(defaultProceduralRoadConfig.curveAngleMax + 0.02);
      }
      if (seg.type === 'junction') hasJunction = true;
    }

    expect(hasStraight).toBe(true);
    expect(hasCurve).toBe(true);
    expect(hasJunction).toBe(true);
  });

  it('validates config invariants fail-fast', () => {
    expect(() =>
      validateProceduralRoadConfig({ ...defaultProceduralRoadConfig, maxSegments: 0 }),
    ).toThrow();
    expect(() =>
      validateProceduralRoadConfig({ ...defaultProceduralRoadConfig, curveProbability: 1.5 }),
    ).toThrow();
    expect(() =>
      validateProceduralRoadConfig({
        ...defaultProceduralRoadConfig,
        segmentLengthMin: 120,
        segmentLengthMax: 80,
      }),
    ).toThrow();
  });

  it('produces uniform [0, 1) values from createSeededRng', () => {
    const rng = createSeededRng(42);
    for (let i = 0; i < 50; i++) {
      const value = rng();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });
});
