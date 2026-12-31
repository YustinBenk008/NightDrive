import type RAPIER from '@dimforge/rapier3d-compat';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { IDisposable } from '@/rendering/lifecycle/DisposableStore';
import { computeSegmentBounds } from './RoadMath';
import type { RoadMeshFactory } from './RoadMeshBuilder';
import type { RoadPhysicsMaker } from './RoadPhysicsMaker';
import type { RoadNetwork, RoadSegment, StreamingConfig, Vec3 } from './RoadSegment';
import { defaultStreamingConfig, validateStreamingConfig } from './RoadSegment';

export interface TileCoord {
  readonly tx: number;
  readonly tz: number;
}

export interface RoadStreamingHooks {
  readonly onLoadRenderSegment?: (segment: RoadSegment) => void;
  readonly onUnloadRenderSegment?: (segmentId: number) => void;
  readonly onLoadPhysicsSegment?: (segment: RoadSegment) => void;
  readonly onUnloadPhysicsSegment?: (segmentId: number) => void;
}

function tileKey(tx: number, tz: number): string {
  return `${tx},${tz}`;
}

function parseTileKey(key: string): TileCoord {
  const comma = key.indexOf(',');
  return {
    tx: Number(key.slice(0, comma)),
    tz: Number(key.slice(comma + 1)),
  };
}

/**
 * Spatial tile-based streaming manager for procedural road networks.
 *
 * Indexes road segments into square `tileSize × tileSize` cells and streams
 * render geometry (within `renderRadius`) and physics colliders (within
 * `physicsRadius`) independently with bounded per-frame load/unload budgets.
 * Segments spanning multiple tiles are reference-counted so each segment is
 * loaded at most once and unloaded only when every overlapping tile leaves range.
 */
export class RoadStreamingManager implements IDisposable {
  private readonly network: RoadNetwork;
  private readonly config: StreamingConfig;
  private readonly hooks: RoadStreamingHooks;
  private readonly tileToSegments = new Map<string, number[]>();

  private readonly activeRenderTiles = new Set<string>();
  private readonly activePhysicsTiles = new Set<string>();
  private readonly renderSegmentRefs = new Map<number, number>();
  private readonly physicsSegmentRefs = new Map<number, number>();
  private lastSyncedX = NaN;
  private lastSyncedZ = NaN;
  private hasPendingWork = true;
  private disposed = false;

  constructor(
    network: RoadNetwork,
    config: StreamingConfig = defaultStreamingConfig,
    hooks: RoadStreamingHooks = {},
  ) {
    validateStreamingConfig(config);
    this.network = network;
    this.config = config;
    this.hooks = hooks;
    this.buildSpatialIndex();
  }

  /**
   * Immediately loads all render and physics tiles within range of `position`,
   * ignoring per-frame budgets so initial spawn has complete ground/road coverage.
   */
  preload(position: Vec3): void {
    if (this.disposed) return;
    this.syncDomain(
      position,
      this.config.renderRadius,
      this.activeRenderTiles,
      this.renderSegmentRefs,
      this.hooks.onLoadRenderSegment,
      this.hooks.onUnloadRenderSegment,
      Infinity,
      Infinity,
    );
    this.syncDomain(
      position,
      this.config.physicsRadius,
      this.activePhysicsTiles,
      this.physicsSegmentRefs,
      this.hooks.onLoadPhysicsSegment,
      this.hooks.onUnloadPhysicsSegment,
      Infinity,
      Infinity,
    );
    this.lastSyncedX = position.x;
    this.lastSyncedZ = position.z;
    this.hasPendingWork = false;
  }

  /** Advances streaming by one frame using configured per-frame budgets. */
  update(playerPosition: Vec3): void {
    if (this.disposed) return;
    if (
      !this.hasPendingWork &&
      Math.hypot(playerPosition.x - this.lastSyncedX, playerPosition.z - this.lastSyncedZ) < 2
    ) {
      return;
    }
    const renderPending = this.syncDomain(
      playerPosition,
      this.config.renderRadius,
      this.activeRenderTiles,
      this.renderSegmentRefs,
      this.hooks.onLoadRenderSegment,
      this.hooks.onUnloadRenderSegment,
      this.config.loadPerFrame,
      this.config.unloadPerFrame,
    );
    const physicsPending = this.syncDomain(
      playerPosition,
      this.config.physicsRadius,
      this.activePhysicsTiles,
      this.physicsSegmentRefs,
      this.hooks.onLoadPhysicsSegment,
      this.hooks.onUnloadPhysicsSegment,
      this.config.loadPerFrame,
      this.config.unloadPerFrame,
    );
    this.lastSyncedX = playerPosition.x;
    this.lastSyncedZ = playerPosition.z;
    this.hasPendingWork = renderPending || physicsPending;
  }

  get tilesInRender(): readonly string[] {
    return Array.from(this.activeRenderTiles);
  }

  get tilesInPhysics(): readonly string[] {
    return Array.from(this.activePhysicsTiles);
  }

  get loadedRenderSegmentCount(): number {
    return this.renderSegmentRefs.size;
  }

  get loadedPhysicsSegmentCount(): number {
    return this.physicsSegmentRefs.size;
  }

  getSegments(): ReadonlyMap<number, RoadSegment> {
    return this.network.segments;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    for (const segId of this.renderSegmentRefs.keys()) {
      this.hooks.onUnloadRenderSegment?.(segId);
    }
    for (const segId of this.physicsSegmentRefs.keys()) {
      this.hooks.onUnloadPhysicsSegment?.(segId);
    }
    this.renderSegmentRefs.clear();
    this.physicsSegmentRefs.clear();
    this.activeRenderTiles.clear();
    this.activePhysicsTiles.clear();
  }

  private buildSpatialIndex(): void {
    const size = this.config.tileSize;
    for (const segment of this.network.segments.values()) {
      const bounds = computeSegmentBounds(segment);
      const minTx = Math.floor(bounds.minX / size);
      const maxTx = Math.floor(bounds.maxX / size);
      const minTz = Math.floor(bounds.minZ / size);
      const maxTz = Math.floor(bounds.maxZ / size);

      for (let tx = minTx; tx <= maxTx; tx++) {
        for (let tz = minTz; tz <= maxTz; tz++) {
          const key = tileKey(tx, tz);
          let list = this.tileToSegments.get(key);
          if (!list) {
            list = [];
            this.tileToSegments.set(key, list);
          }
          list.push(segment.id);
        }
      }
    }
  }

  private tileDistanceSq(key: string, px: number, pz: number): number {
    const { tx, tz } = parseTileKey(key);
    const size = this.config.tileSize;
    const cx = (tx + 0.5) * size;
    const cz = (tz + 0.5) * size;
    const dx = cx - px;
    const dz = cz - pz;
    return dx * dx + dz * dz;
  }

  private syncDomain(
    position: Vec3,
    radius: number,
    activeTiles: Set<string>,
    segmentRefs: Map<number, number>,
    onLoad: ((segment: RoadSegment) => void) | undefined,
    onUnload: ((segmentId: number) => void) | undefined,
    loadBudget: number,
    unloadBudget: number,
  ): boolean {
    const size = this.config.tileSize;
    const px = position.x;
    const pz = position.z;
    const radiusSq = (radius + size * 0.75) * (radius + size * 0.75);

    const minTx = Math.floor((px - radius) / size);
    const maxTx = Math.floor((px + radius) / size);
    const minTz = Math.floor((pz - radius) / size);
    const maxTz = Math.floor((pz + radius) / size);

    const desired = new Set<string>();
    for (let tx = minTx; tx <= maxTx; tx++) {
      for (let tz = minTz; tz <= maxTz; tz++) {
        const key = tileKey(tx, tz);
        if (!this.tileToSegments.has(key)) continue;
        if (this.tileDistanceSq(key, px, pz) <= radiusSq) {
          desired.add(key);
        }
      }
    }

    // Load closest entering tiles first.
    const entering: Array<{ key: string; distSq: number }> = [];
    for (const key of desired) {
      if (!activeTiles.has(key)) {
        entering.push({ key, distSq: this.tileDistanceSq(key, px, pz) });
      }
    }
    entering.sort((a, b) => a.distSq - b.distSq);

    const toLoad = Math.min(entering.length, loadBudget);
    for (let i = 0; i < toLoad; i++) {
      const key = entering[i]!.key;
      activeTiles.add(key);
      const segIds = this.tileToSegments.get(key) ?? [];
      for (const segId of segIds) {
        const prev = segmentRefs.get(segId) ?? 0;
        segmentRefs.set(segId, prev + 1);
        if (prev === 0) {
          const seg = this.network.segments.get(segId);
          if (seg) onLoad?.(seg);
        }
      }
    }

    // Unload farthest exiting tiles first.
    const exiting: Array<{ key: string; distSq: number }> = [];
    for (const key of activeTiles) {
      if (!desired.has(key)) {
        exiting.push({ key, distSq: this.tileDistanceSq(key, px, pz) });
      }
    }
    exiting.sort((a, b) => b.distSq - a.distSq);

    const toUnload = Math.min(exiting.length, unloadBudget);
    for (let i = 0; i < toUnload; i++) {
      const key = exiting[i]!.key;
      activeTiles.delete(key);
      const segIds = this.tileToSegments.get(key) ?? [];
      for (const segId of segIds) {
        const prev = segmentRefs.get(segId) ?? 0;
        if (prev <= 1) {
          segmentRefs.delete(segId);
          onUnload?.(segId);
        } else {
          segmentRefs.set(segId, prev - 1);
        }
      }
    }

    return entering.length > toLoad || exiting.length > toUnload;
  }
}

/**
 * Production helper wiring a {@link RoadStreamingManager} to real Babylon.js
 * meshes (via {@link RoadMeshFactory}) and Rapier rigid bodies (via
 * {@link RoadPhysicsMaker}).
 */
export function createBabylonRapierRoadStreamer(options: {
  readonly network: RoadNetwork;
  readonly scene: Scene;
  readonly world: RAPIER.World;
  readonly meshFactory: RoadMeshFactory;
  readonly physicsMaker: RoadPhysicsMaker;
  readonly config?: StreamingConfig;
}): RoadStreamingManager {
  const { network, scene, world, meshFactory, physicsMaker } = options;
  const renderMeshes = new Map<number, { road: Mesh; divider: Mesh | null }>();
  const physicsBodies = new Map<number, RAPIER.RigidBody>();

  return new RoadStreamingManager(network, options.config ?? defaultStreamingConfig, {
    onLoadRenderSegment: (segment): void => {
      const road = meshFactory.buildSegmentMesh(segment, scene);
      const divider = meshFactory.buildDividerMesh([segment], scene, `road_div_${segment.id}`);
      renderMeshes.set(segment.id, { road, divider });
    },
    onUnloadRenderSegment: (segmentId): void => {
      const entry = renderMeshes.get(segmentId);
      if (!entry) return;
      entry.road.dispose();
      entry.divider?.dispose();
      renderMeshes.delete(segmentId);
    },
    onLoadPhysicsSegment: (segment): void => {
      const body = physicsMaker.createSegmentCollider(segment, world);
      physicsBodies.set(segment.id, body);
    },
    onUnloadPhysicsSegment: (segmentId): void => {
      const body = physicsBodies.get(segmentId);
      if (!body) return;
      world.removeRigidBody(body);
      physicsBodies.delete(segmentId);
    },
  });
}
