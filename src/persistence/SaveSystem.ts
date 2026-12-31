export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export interface SaveData {
  readonly version: 1;
  readonly bestScore: number;
  readonly bestDistanceMeters: number;
  readonly bestDeliveries: number;
  readonly totalDistanceMeters: number;
  readonly totalDeliveries: number;
  readonly totalRuns: number;
  readonly lastSeed: number;
  readonly updatedAt: string | null;
}

export interface RunSummary {
  readonly score: number;
  readonly distanceMeters: number;
  readonly deliveries: number;
  readonly seed: number;
}

export interface RecordRunResult {
  readonly data: SaveData;
  readonly isNewBestScore: boolean;
  readonly isNewBestDistance: boolean;
  readonly isNewBestDeliveries: boolean;
}

const DEFAULT_SAVE_KEY = 'nightdrive:save:v1';

export function createEmptySaveData(seed = 0x5eed): SaveData {
  return {
    version: 1,
    bestScore: 0,
    bestDistanceMeters: 0,
    bestDeliveries: 0,
    totalDistanceMeters: 0,
    totalDeliveries: 0,
    totalRuns: 0,
    lastSeed: seed,
    updatedAt: null,
  };
}

function safeNonNegative(value: unknown, fallback = 0): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return fallback;
  return value;
}

function safeInteger(value: unknown, fallback = 0): number {
  return Math.floor(safeNonNegative(value, fallback));
}

function getSafeLocalStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

/**
 * Versioned localStorage persistence for NightDrive run records and lifetime
 * statistics. Accepts an injectable {@link StorageLike} for deterministic unit
 * tests and degrades safely when storage is unavailable or corrupted.
 */
export class SaveSystem {
  private readonly storage: StorageLike | null;
  private readonly key: string;
  private cached: SaveData;

  constructor(options: { readonly storage?: StorageLike | null; readonly key?: string } = {}) {
    this.storage = options.storage !== undefined ? options.storage : getSafeLocalStorage();
    this.key = options.key ?? DEFAULT_SAVE_KEY;
    this.cached = this.load();
  }

  load(): SaveData {
    if (!this.storage) {
      return createEmptySaveData();
    }
    try {
      const raw = this.storage.getItem(this.key);
      if (!raw) return createEmptySaveData();
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed !== 'object' || parsed === null) {
        return createEmptySaveData();
      }
      const record = parsed as Record<string, unknown>;
      if (record['version'] !== 1) {
        return createEmptySaveData();
      }
      const data: SaveData = {
        version: 1,
        bestScore: safeInteger(record['bestScore']),
        bestDistanceMeters: safeNonNegative(record['bestDistanceMeters']),
        bestDeliveries: safeInteger(record['bestDeliveries']),
        totalDistanceMeters: safeNonNegative(record['totalDistanceMeters']),
        totalDeliveries: safeInteger(record['totalDeliveries']),
        totalRuns: safeInteger(record['totalRuns']),
        lastSeed:
          typeof record['lastSeed'] === 'number' && Number.isFinite(record['lastSeed'])
            ? record['lastSeed']
            : 0x5eed,
        updatedAt: typeof record['updatedAt'] === 'string' ? record['updatedAt'] : null,
      };
      this.cached = data;
      return data;
    } catch {
      return createEmptySaveData();
    }
  }

  getData(): SaveData {
    return this.cached;
  }

  save(data: SaveData): void {
    this.cached = data;
    if (!this.storage) return;
    try {
      this.storage.setItem(this.key, JSON.stringify(data));
    } catch {
      // Ignore storage quota or security errors.
    }
  }

  recordRun(summary: RunSummary, nowIso: string = new Date().toISOString()): RecordRunResult {
    const prev = this.cached;
    const score = safeInteger(summary.score);
    const distanceMeters = safeNonNegative(summary.distanceMeters);
    const deliveries = safeInteger(summary.deliveries);

    const isNewBestScore = score > prev.bestScore;
    const isNewBestDistance = distanceMeters > prev.bestDistanceMeters;
    const isNewBestDeliveries = deliveries > prev.bestDeliveries;

    const next: SaveData = {
      version: 1,
      bestScore: Math.max(prev.bestScore, score),
      bestDistanceMeters: Math.max(prev.bestDistanceMeters, distanceMeters),
      bestDeliveries: Math.max(prev.bestDeliveries, deliveries),
      totalDistanceMeters: prev.totalDistanceMeters + distanceMeters,
      totalDeliveries: prev.totalDeliveries + deliveries,
      totalRuns: prev.totalRuns + 1,
      lastSeed: Number.isFinite(summary.seed) ? summary.seed : prev.lastSeed,
      updatedAt: nowIso,
    };

    this.save(next);
    return {
      data: next,
      isNewBestScore,
      isNewBestDistance,
      isNewBestDeliveries,
    };
  }

  reset(): SaveData {
    const empty = createEmptySaveData();
    this.cached = empty;
    if (this.storage) {
      try {
        if (this.storage.removeItem) {
          this.storage.removeItem(this.key);
        } else {
          this.storage.setItem(this.key, JSON.stringify(empty));
        }
      } catch {
        // Ignore storage errors.
      }
    }
    return empty;
  }
}
