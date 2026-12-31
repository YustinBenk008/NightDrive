import { describe, expect, it, vi } from 'vitest';
import { generateRoadNetwork } from '@/road/RoadGenerator';
import { RoadStreamingManager } from '@/road/RoadStreamingManager';
import { defaultProceduralRoadConfig, defaultStreamingConfig } from '@/road/RoadSegment';

describe('RoadStreamingManager', () => {
  it('streams tiles within renderRadius and physicsRadius respecting per-frame budgets', () => {
    const network = generateRoadNetwork({
      ...defaultProceduralRoadConfig,
      seed: 777,
      maxSegments: 40,
    });

    const loadedRender = new Set<number>();
    const loadedPhysics = new Set<number>();
    const onLoadRenderSegment = vi.fn((seg: { id: number }) => {
      // Ref-counting must ensure each segment is loaded at most once.
      expect(loadedRender.has(seg.id)).toBe(false);
      loadedRender.add(seg.id);
    });
    const onUnloadRenderSegment = vi.fn((id: number) => {
      expect(loadedRender.has(id)).toBe(true);
      loadedRender.delete(id);
    });
    const onLoadPhysicsSegment = vi.fn((seg: { id: number }) => {
      expect(loadedPhysics.has(seg.id)).toBe(false);
      loadedPhysics.add(seg.id);
    });
    const onUnloadPhysicsSegment = vi.fn((id: number) => {
      expect(loadedPhysics.has(id)).toBe(true);
      loadedPhysics.delete(id);
    });

    const streamer = new RoadStreamingManager(
      network,
      {
        ...defaultStreamingConfig,
        tileSize: 50,
        renderRadius: 150,
        physicsRadius: 250,
        loadPerFrame: 2,
        unloadPerFrame: 2,
      },
      {
        onLoadRenderSegment,
        onUnloadRenderSegment,
        onLoadPhysicsSegment,
        onUnloadPhysicsSegment,
      },
    );

    // Before first update, nothing is loaded.
    expect(streamer.tilesInRender).toHaveLength(0);
    expect(streamer.tilesInPhysics).toHaveLength(0);

    // Single update loads at most loadPerFrame=2 tiles per domain.
    streamer.update({ x: 0, y: 0, z: 0 });
    expect(streamer.tilesInRender.length).toBeGreaterThan(0);
    expect(streamer.tilesInRender.length).toBeLessThanOrEqual(2);
    expect(streamer.tilesInPhysics.length).toBeGreaterThan(0);
    expect(streamer.tilesInPhysics.length).toBeLessThanOrEqual(2);

    // Preload loads everything within radius immediately.
    streamer.preload({ x: 0, y: 0, z: 0 });
    expect(streamer.tilesInPhysics.length).toBeGreaterThanOrEqual(streamer.tilesInRender.length);
    expect(streamer.loadedRenderSegmentCount).toBe(loadedRender.size);
    expect(streamer.loadedPhysicsSegmentCount).toBe(loadedPhysics.size);

    // Move far away (x=10000, z=10000): tiles unload gradually at unloadPerFrame=2.
    const initialRenderTiles = streamer.tilesInRender.length;
    streamer.update({ x: 10000, y: 0, z: 10000 });
    expect(streamer.tilesInRender.length).toBe(Math.max(0, initialRenderTiles - 2));

    // Continue updating until all tiles are unloaded.
    for (let i = 0; i < 40; i++) {
      streamer.update({ x: 10000, y: 0, z: 10000 });
    }
    expect(streamer.tilesInRender).toHaveLength(0);
    expect(streamer.tilesInPhysics).toHaveLength(0);
    expect(loadedRender.size).toBe(0);
    expect(loadedPhysics.size).toBe(0);
  });

  it('disposes all active segments cleanly and is idempotent', () => {
    const network = generateRoadNetwork({ ...defaultProceduralRoadConfig, maxSegments: 12 });
    const unloadedRender: number[] = [];
    const unloadedPhysics: number[] = [];

    const streamer = new RoadStreamingManager(network, defaultStreamingConfig, {
      onUnloadRenderSegment: (id): void => {
        unloadedRender.push(id);
      },
      onUnloadPhysicsSegment: (id): void => {
        unloadedPhysics.push(id);
      },
    });

    streamer.preload({ x: 0, y: 0, z: 0 });
    const activeRenderCount = streamer.loadedRenderSegmentCount;
    const activePhysicsCount = streamer.loadedPhysicsSegmentCount;
    expect(activeRenderCount).toBeGreaterThan(0);

    streamer.dispose();
    streamer.dispose();

    expect(unloadedRender).toHaveLength(activeRenderCount);
    expect(unloadedPhysics).toHaveLength(activePhysicsCount);
    expect(streamer.tilesInRender).toHaveLength(0);
    expect(streamer.tilesInPhysics).toHaveLength(0);
  });
});
