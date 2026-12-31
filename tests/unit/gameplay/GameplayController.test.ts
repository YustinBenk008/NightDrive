import { describe, it, expect } from 'vitest';
import { GameplayController } from '@/gameplay/GameplayController';
import { defaultGameplayConfig } from '@/config/gameplayConfig';
import { SaveSystem, type StorageLike } from '@/persistence/SaveSystem';
import { defaultProceduralRoadConfig, generateRoadNetwork } from '@/road';

function createMemoryStorage(): StorageLike {
  const store = new Map<string, string>();
  return {
    getItem(key: string): string | null {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      store.set(key, value);
    },
    removeItem(key: string): void {
      store.delete(key);
    },
  };
}

describe('GameplayController', () => {
  it('stays in ready phase without ticking timer until the player drives', () => {
    const network = generateRoadNetwork({
      ...defaultProceduralRoadConfig,
      seed: 101,
      maxSegments: 40,
    });
    const saveSystem = new SaveSystem({ storage: createMemoryStorage() });
    const ctrl = new GameplayController({
      network,
      spawnPosition: { x: 0, y: 1.5, z: -5 },
      saveSystem,
    });

    expect(ctrl.getPhase()).toBe('ready');
    expect(ctrl.getCurrentTarget()).not.toBeNull();

    // Idle frames do not drain timer or start the run.
    const idleSnap = ctrl.update(
      {
        position: { x: 0, y: 1.5, z: -5 },
        forward: { x: 0, y: 0, z: 1 },
        speedMps: 0,
        throttle: 0,
        upsideDown: false,
      },
      0.2,
    );
    expect(idleSnap.phase).toBe('ready');
    expect(idleSnap.timerSeconds).toBe(defaultGameplayConfig.initialTimerSeconds);
    expect(idleSnap.lastEvent).toBeNull();

    // Applying throttle starts the active run.
    const startSnap = ctrl.update(
      {
        position: { x: 0, y: 1.5, z: -5 },
        forward: { x: 0, y: 0, z: 1 },
        speedMps: 0.2,
        throttle: 0.5,
        upsideDown: false,
      },
      0.016,
    );
    expect(startSnap.phase).toBe('active');
    expect(startSnap.lastEvent).toBe('started');
  });

  it('accumulates distance, completes deliveries with bonus time/score, and advances target', () => {
    const network = generateRoadNetwork({
      ...defaultProceduralRoadConfig,
      seed: 303,
      maxSegments: 45,
    });
    const saveSystem = new SaveSystem({ storage: createMemoryStorage() });
    const ctrl = new GameplayController({
      network,
      spawnPosition: { x: 0, y: 1.5, z: -5 },
      saveSystem,
      config: { ...defaultGameplayConfig, initialTimerSeconds: 60 },
    });

    // Activate run.
    ctrl.update(
      {
        position: { x: 0, y: 1.5, z: -5 },
        forward: { x: 0, y: 0, z: 1 },
        speedMps: 5,
        throttle: 1,
        upsideDown: false,
      },
      0.1,
    );

    const firstTarget = ctrl.getCurrentTarget()!;
    expect(firstTarget).not.toBeNull();

    // Drive 10m forward smoothly (under teleport spike cap) to accumulate distance score.
    const midSnap = ctrl.update(
      {
        position: { x: 0, y: 1.5, z: 5 },
        forward: { x: 0, y: 0, z: 1 },
        speedMps: 10,
        throttle: 1,
        upsideDown: false,
      },
      0.2,
    );
    expect(midSnap.distanceMeters).toBeCloseTo(10, 4);
    expect(midSnap.score).toBe(10);
    expect(midSnap.timerSeconds).toBeCloseTo(59.8, 3);

    // Arrive directly inside checkpoint radius (teleport distance ignored for distanceMeters,
    // but checkpoint arrival triggers immediately).
    const arriveSnap = ctrl.update(
      {
        position: { x: firstTarget.position.x, y: 1.5, z: firstTarget.position.z },
        forward: { x: 0, y: 0, z: 1 },
        speedMps: 8,
        throttle: 0.5,
        upsideDown: false,
      },
      0.2,
    );
    expect(arriveSnap.lastEvent).toBe('delivery_completed');
    expect(arriveSnap.deliveriesCompleted).toBe(1);
    expect(arriveSnap.score).toBeGreaterThan(defaultGameplayConfig.deliveryBaseScore);
    expect(arriveSnap.timerSeconds).toBeGreaterThan(60);
    expect(ctrl.getCurrentTarget()?.segmentId).not.toBe(firstTarget.segmentId);
  });

  it('transitions to gameover on timer expiry, saves record, and resets cleanly', () => {
    const network = generateRoadNetwork({
      ...defaultProceduralRoadConfig,
      seed: 505,
      maxSegments: 40,
    });
    const saveSystem = new SaveSystem({ storage: createMemoryStorage() });
    const ctrl = new GameplayController({
      network,
      spawnPosition: { x: 0, y: 1.5, z: -5 },
      saveSystem,
      config: { ...defaultGameplayConfig, initialTimerSeconds: 0.3 },
    });

    // Activate & drive 15m.
    ctrl.update(
      {
        position: { x: 0, y: 1.5, z: -5 },
        forward: { x: 0, y: 0, z: 1 },
        speedMps: 5,
        throttle: 1,
        upsideDown: false,
      },
      0.1,
    );
    ctrl.update(
      {
        position: { x: 0, y: 1.5, z: 10 },
        forward: { x: 0, y: 0, z: 1 },
        speedMps: 12,
        throttle: 1,
        upsideDown: false,
      },
      0.2,
    );

    // Next 0.2s expires the 0.3s timer.
    const overSnap = ctrl.update(
      {
        position: { x: 0, y: 1.5, z: 15 },
        forward: { x: 0, y: 0, z: 1 },
        speedMps: 10,
        throttle: 0,
        upsideDown: false,
      },
      0.2,
    );
    expect(overSnap.phase).toBe('gameover');
    expect(overSnap.gameOverReason).toBe('time_expired');
    expect(overSnap.lastEvent).toBe('game_over');
    expect(overSnap.isNewRecord).toBe(true);
    expect(saveSystem.getData().bestScore).toBe(overSnap.score);
    expect(saveSystem.getData().totalRuns).toBe(1);

    // Reset returns to ready while preserving bestScore.
    ctrl.resetRun({ x: 0, y: 1.5, z: -5 });
    const resetSnap = ctrl.getSnapshot();
    expect(resetSnap.phase).toBe('ready');
    expect(resetSnap.score).toBe(0);
    expect(resetSnap.distanceMeters).toBe(0);
    expect(resetSnap.bestScore).toBe(overSnap.score);
  });

  it('triggers rolled_over game over after upsideDownGraceSeconds and computes bearings accurately', () => {
    const network = generateRoadNetwork({
      ...defaultProceduralRoadConfig,
      seed: 707,
      maxSegments: 40,
    });
    const saveSystem = new SaveSystem({ storage: createMemoryStorage() });
    const ctrl = new GameplayController({
      network,
      spawnPosition: { x: 0, y: 1.5, z: -5 },
      saveSystem,
      config: { ...defaultGameplayConfig, upsideDownGraceSeconds: 0.6 },
    });

    ctrl.update(
      {
        position: { x: 0, y: 1.5, z: -5 },
        forward: { x: 0, y: 0, z: 1 },
        speedMps: 4,
        throttle: 1,
        upsideDown: false,
      },
      0.1,
    );

    // Roll over for 0.25s + 0.25s + 0.05s = 0.55s (> 0.5s warning threshold, < 0.6s grace).
    for (const stepDt of [0.25, 0.25]) {
      ctrl.update(
        {
          position: { x: 0, y: 1.5, z: -5 },
          forward: { x: 0, y: 0, z: 1 },
          speedMps: 0,
          throttle: 0,
          upsideDown: true,
        },
        stepDt,
      );
    }
    const warnSnap = ctrl.update(
      {
        position: { x: 0, y: 1.5, z: -5 },
        forward: { x: 0, y: 0, z: 1 },
        speedMps: 0,
        throttle: 0,
        upsideDown: true,
      },
      0.05,
    );
    expect(warnSnap.phase).toBe('active');
    expect(warnSnap.upsideDownWarning).toBe(true);
    expect(Math.abs(warnSnap.targetBearingRad)).toBeLessThanOrEqual(Math.PI);

    const endSnap = ctrl.update(
      {
        position: { x: 0, y: 1.5, z: -5 },
        forward: { x: 0, y: 0, z: 1 },
        speedMps: 0,
        throttle: 0,
        upsideDown: true,
      },
      0.1,
    );
    expect(endSnap.phase).toBe('gameover');
    expect(endSnap.gameOverReason).toBe('rolled_over');
  });
});
