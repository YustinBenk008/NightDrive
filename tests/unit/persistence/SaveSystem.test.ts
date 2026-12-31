import { describe, it, expect } from 'vitest';
import { SaveSystem, createEmptySaveData, type StorageLike } from '@/persistence/SaveSystem';

function createMemoryStorage(): StorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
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

describe('SaveSystem', () => {
  it('loads empty defaults when storage has no entry or is null', () => {
    const mem = createMemoryStorage();
    const sys = new SaveSystem({ storage: mem });
    expect(sys.getData()).toEqual(createEmptySaveData());

    const noStorage = new SaveSystem({ storage: null });
    expect(noStorage.getData()).toEqual(createEmptySaveData());
  });

  it('persists runs, tracks best records, and accumulates lifetime totals', () => {
    const mem = createMemoryStorage();
    const sys = new SaveSystem({ storage: mem });

    const r1 = sys.recordRun(
      { score: 1200, distanceMeters: 450.5, deliveries: 2, seed: 42 },
      '2026-12-30T00:00:00.000Z',
    );
    expect(r1.isNewBestScore).toBe(true);
    expect(r1.isNewBestDistance).toBe(true);
    expect(r1.isNewBestDeliveries).toBe(true);
    expect(r1.data.bestScore).toBe(1200);
    expect(r1.data.totalRuns).toBe(1);
    expect(r1.data.lastSeed).toBe(42);

    const r2 = sys.recordRun(
      { score: 800, distanceMeters: 600, deliveries: 1, seed: 99 },
      '2026-12-30T01:00:00.000Z',
    );
    expect(r2.isNewBestScore).toBe(false);
    expect(r2.isNewBestDistance).toBe(true);
    expect(r2.isNewBestDeliveries).toBe(false);
    expect(r2.data.bestScore).toBe(1200);
    expect(r2.data.bestDistanceMeters).toBe(600);
    expect(r2.data.bestDeliveries).toBe(2);
    expect(r2.data.totalDistanceMeters).toBeCloseTo(1050.5, 5);
    expect(r2.data.totalDeliveries).toBe(3);
    expect(r2.data.totalRuns).toBe(2);
    expect(r2.data.lastSeed).toBe(99);

    // Reloading into a new SaveSystem instance recovers persisted state.
    const reloaded = new SaveSystem({ storage: mem });
    expect(reloaded.getData()).toEqual(r2.data);
  });

  it('recovers safely from corrupted JSON, wrong schema version, and negative values', () => {
    const mem = createMemoryStorage();
    mem.setItem('nightdrive:save:v1', '{broken json');
    expect(new SaveSystem({ storage: mem }).getData()).toEqual(createEmptySaveData());

    mem.setItem('nightdrive:save:v1', JSON.stringify({ version: 99, bestScore: 5000 }));
    expect(new SaveSystem({ storage: mem }).getData()).toEqual(createEmptySaveData());

    mem.setItem(
      'nightdrive:save:v1',
      JSON.stringify({
        version: 1,
        bestScore: -50,
        bestDistanceMeters: Number.NaN,
        bestDeliveries: 3.9,
        totalDistanceMeters: 100,
        totalDeliveries: 4,
        totalRuns: 2,
        lastSeed: 7,
        updatedAt: '2026-12-30T00:00:00.000Z',
      }),
    );
    const sanitized = new SaveSystem({ storage: mem }).getData();
    expect(sanitized.bestScore).toBe(0);
    expect(sanitized.bestDistanceMeters).toBe(0);
    expect(sanitized.bestDeliveries).toBe(3);
    expect(sanitized.totalRuns).toBe(2);
  });

  it('resets stored data and tolerates storage exceptions', () => {
    const mem = createMemoryStorage();
    const sys = new SaveSystem({ storage: mem });
    sys.recordRun({ score: 500, distanceMeters: 120, deliveries: 1, seed: 1 });
    expect(mem.store.size).toBe(1);

    const cleared = sys.reset();
    expect(cleared).toEqual(createEmptySaveData());
    expect(mem.store.size).toBe(0);

    const throwingStorage: StorageLike = {
      getItem(): string | null {
        throw new Error('blocked');
      },
      setItem(): void {
        throw new Error('quota');
      },
      removeItem(): void {
        throw new Error('denied');
      },
    };
    const safe = new SaveSystem({ storage: throwingStorage });
    expect(() =>
      safe.recordRun({ score: 100, distanceMeters: 50, deliveries: 0, seed: 1 }),
    ).not.toThrow();
    expect(safe.getData().bestScore).toBe(100);
    expect(() => safe.reset()).not.toThrow();
  });
});
