# Phase 6: Procedural Road Generator — Architecture Design

> **Purpose:** Define the architecture, API contracts, data structures, and integration points for a procedural road network generator that replaces the current hardcoded 6-segment road network.

**Status:** Design (not implemented)
**Date:** 2026-08-03

---

## Motivation

The current road network (`src/config/roadConfig.ts`) defines 6 hardcoded, axis-aligned, straight-only road segments on a 600×600 static ground plane. This limits the game to a fixed map that the player exhausts in seconds at full speed. A procedural road generator would:

1. Create unbounded road networks deterministically from a seed
2. Support curves, junctions, and varied driving experiences
3. Enable world streaming so the map grows as the player drives
4. Serve as foundation for future content (paired terrain, landmarks, narrative triggers)

## Key Design Decisions

### 1. Road definition: Bézier-based segments with precomputed metadata

Roads are no longer axis-aligned boxes. Each segment is defined by control points (3D for future elevation), with metadata precomputed once at generation time.

### 2. Deterministic generation via PRNG

The entire network derives from a seed. Same seed → identical roads every run. This is critical for testability and for narrative placement (story events will be placed relative to deterministic road geometry).

### 3. Tile-based streaming with radius-based loading

The world is divided into 50m square tiles. Physics loads at 300m, rendering loads at 200m. Tiles outside these radii are unloaded. This bounds memory and physics body count regardless of how far the player drives.

### 4. Separate data from presentation

The road generation engine outputs pure data (`RoadSegment[]`). A separate render module converts data to Babylon.js meshes. A separate physics module converts data to Rapier colliders. This keeps generation pure and testable.

### 5. Ground follows the player

The ground plane is replaced by a dynamic plane that recenters periodically to stay under the vehicle. This is simpler and more performant than tiled terrain for v1.

---

## New Directory: `src/road/`

```
src/road/
├── RoadSegment.ts          // Data types (replaces config/roadConfig.ts types)
├── RoadGenerator.ts        // Procedural generation algorithm
├── RoadMeshBuilder.ts      // Babylon.js mesh construction
├── RoadPhysicsMaker.ts     // Rapier collider construction
├── RoadStreamingManager.ts // Tile loading/unloading lifecycle
├── RoadMath.ts             // Bezier sampling, arc length, segment queries
└── index.ts                // Barrel exports
```

---

## API Contracts

### `RoadSegment` (data shape)

```ts
type RoadSegmentType = 'straight' | 'curve' | 'junction';

interface RoadSegment {
  id: number;
  type: RoadSegmentType;
  /**
   * Control points in world space (XZ plane for v1, Y=0).
   * Straight: 2 points (start, end).
   * Curve: 4 points (cubic bezier).
   * Junctions: >=3 points connecting to branch segments.
   */
  controlPoints: readonly Vec3[];
  width: number;
  length: number; // precomputed arc length
  startPoint: Vec3; // convenience, = controlPoints[0]
  endPoint: Vec3; // convenience, = controlPoints[last]
  startTangent: Vec3; // normalized direction at segment start
  endTangent: Vec3; // normalized direction at segment end
  markingMode: 'centerline_dashed' | 'none';
  surface: 'asphalt';
}

interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}
```

### `RoadNetwork`

```ts
interface RoadNetwork {
  readonly seed: number;
  readonly segments: ReadonlyMap<number, RoadSegment>;
  readonly generationOrder: readonly number[]; // IDs in generation sequence
  readonly bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}
```

### `RoadGenerator` (pure function)

```ts
interface ProceduralConfig {
  seed: number;
  maxSegments: number; // total network generation limit
  segmentLengthMin: number; // ~80m
  segmentLengthMax: number; // ~150m
  curveProbability: number; // 0–1
  curveAngleMin: number; // radians, ~10° = 0.175
  curveAngleMax: number; // radians, ~45° = 0.785
  curveRadiusMin: number;
  junctionProbability: number; // 0–1
  junctionBranchLength: number; // length of junction arms
}

function generateRoadNetwork(config: ProceduralConfig): RoadNetwork;
```

**Algorithm:** L-system with probabilistic branching.

1. Start at `(0, 0)` facing `+Z`.
2. Seed a mulberry-based PRNG (same pattern as `seededRandom` in `NightScene.ts`).
3. Maintain a "frontier": active endpoints with their positions and directions.
4. For each frontier point:
   - Extend a straight segment ahead (`segmentLengthMin → segmentLengthMax`).
   - With probability `curveProbability`, create a curve (bezier) turning by `curveAngleMin → curveAngleMax`.
   - With probability `junctionProbability`, branch a T-junction with arms of `junctionBranchLength`.
5. Continue until `maxSegments` is reached.

### `RoadMeshBuilder`

```ts
interface RoadMeshFactory {
  buildSegmentMeshes(segments: RoadSegment[], scene: Scene): Mesh[];
  buildDividerMesh(segments: RoadSegment[], scene: Scene): Mesh;
}

function createRoadMeshBuilder(
  material: StandardMaterial,
  dividerMaterial: StandardMaterial,
): RoadMeshFactory;
```

**Construction:**

- **Straight segments:** `MeshBuilder.CreateBox(…)` (cheapest).
- **Curved segments:** `MeshBuilder.CreateRibbon(…)` (32 samples on bezier curve).
- **Divider markings:** single merged `MeshBuilder.CreateBox` for all centerline dashes, batched per tile. Alternative: transparent emissive strip with transparent mask plane.

### `RoadPhysicsMaker`

```ts
interface RoadPhysicsMaker {
  createSegmentCollider(segment: RoadType, world: RAPIER.World): RAPIER.RigidBody;

  createGroundCollider(world: RAPIER.World, extent: number): RAPIER.RigidBody;
}

function createRoadPhysicsMaker(): RoadPhysicsMaker;
```

**Collision representation:**

- Straight: `ColliderDesc.cuboid(halfWidth, halfY, halfLength)` — cheapest.
- Curve: `ColliderDesc.trimesh(vertices, indices)` — needed to match curved geometry.
- Ground: `ColliderDesc.cuboid(halfExtent, 0.25, halfExtent)` — large flat plane that follows player.

### `RoadStreamingManager`

```ts
interface RoadStreamingManager {
  update(playerPosition: Vec3): void;
  readonly tilesInRender: readonly number[];
  readonly tilesInPhysics: readonly number[];
  getSegments(): ReadonlyMap<number, RoadSegment>;
  dispose(): void;
}

interface StreamingConfig {
  tileSize: number; // 50
  renderRadius: number; // 200
  physicsRadius: number; // 300
  ddPerFrame: number; // 2
  unloadPerFrame: number; // 2
}
```

---

## Integration Points

### What changes in `GameApplication.ts`

**Before (current):**

```
createEngine → createPhysicsWorld(hardcoded road colliders) → createScene(hardcoded roads) → createVehicle(fixed spawn)
```

**After:**

```
createEngine
  → Rapier.init()
    → RoadNetwork = generateRoadNetwork(seed)
    → createGround(body, roads.origin)
    → createRoadPhysics(from roads)
    → createScene({ roadSegments: roads })
    → createVehicle({ spawnPosition: roads.origin.startPoint })
    → createStreamingManager(roads, scene)
```

### 2. What changes in `NightScene.ts`

- `addRoads()` takes `RoadSegment[]` instead of hardcoded `defaultRoadNetwork`
- `addDividers()` is replaced by `addDividersMerged()` (single merged mesh)
- `addStreetLamps()` adapts position for generated roads (follows road direction)
- `addTrees()` adapts position for generated roads, uses `isOnRoad()` function with passing road list, or replaces with instance-based tree placement along the road edge
- The static `${DEFAULT.groundSize: 600}` replaces by streaming ground plane

### 3. What changes in `VehicleController.ts`

- `spawnPosition` is no longer `(0, 1.5, -5)` fixed; it reads from `roadNetwork.origin.startPoint` biased +Y = chassis COM height.
- Orientation computed from `roadNetwork.origin.startTangent` → Quaternion.

### 4. What changes in `roadConfig.ts`

Completely replaced by `src/road/RoadSegment.ts` types + `src/road/RoadConfig.ts` with `ProceduralConfig` types. Old file can be deleted after migration.

---

## Impact on Existing Systems

### Physics

- Static bodies for road segments now exit every tile plus a dynamic ground plane that follows player. Total allocated: <200 static rigid bodies at any time (well within Rapier limits of 10000).
- Raycast performance is unchanged: 4 rays per physics step.

### Rendering

- Road meshes per tile: ~5–10 draw calls (after merging box + ribbon). Divider markings: 1 merged draw call per tile.
- Trees: current 275 standalone meshes must be instanced or merged per tile (~5 draw calls per tile for instance-of trees). This is a prerequisite change.

### Streaming

- At 50 mph moving forward, a tile boundary crosses every ~5 seconds. Loading latency: 2 tiles per frame at 60 FPS = 2 loads every 16ms — at 50m tile, 1 new tile loaded ~once per 5s. The buffer ensures no pop-in.

---

## Unknowns and Open Questions

1. **Elevation variation (bridges, hills)?** v1 should use flat Y=0 for all road segments. Adding height to control points enables bridges/overpasses in a future version.
2. **Tree strategy** — currently a significant performance problem. Should be moved to instancing as a per-tile approach. What's the timeline for instancing vs merge?
3. **Lamp placement** — should lights follow the road geometry or remain the fixed 60m-spaced point lights?
4. **Segment count vs maxSegments** — what's the desired range for total road? 200 segments gives ~6km of road.
5. **Crossing over existing roads** — bridges or overpasses? Phase 5 does not in this version.
6. **Vehicle reset position** — should the R key return the player to the latest origin or last checkpoint? Currently R resets to origin.

---

## Test Plan

### Unit Tests

| What                        | File                                           | Tests                                                                                  |
| --------------------------- | ---------------------------------------------- | -------------------------------------------------------------------------------------- |
| PRNG determinism            | `tests/unit/road/RoadGenerator.test.ts`        | Same seed → same output; different seeds → different mileage                           |
| Curve angle constraints     | Same file                                      | All angles within range                                                                |
| Start tangent ↔ end tangent | Same file                                      | StartTangent and startPosition consistent                                              |
| RoadMeshBuilder             | `tests/unit/road/RoadMeshBuilder.test.ts`      | Straight and curve mesh produce correct vertex count, with expected dimensions         |
| RoadPhysicsMaker            | `tests/unit/road/RoadPhysicsMaker.test.ts`     | Collider position matches segment centre, cuboid vs trimesh based on type              |
| Segment arc length estimate | `tests/unit/road/RoadMath.test.ts`             | Arc ≤ straight-line distance ≤ arc * 1.1 for typical bends                             |
| Streaming loads then loads  | `tests/unit/road/RoadStreamingManager.test.ts` | Tiles loaded at positions within radius, unloaded outside, fixed tile budget per frame |

### E2E Tests (Playwright)

- Vehicle spawns on origin road segment
- Player can drive forward and enter a curve (by watching forward velocity change direction)
- R-key reset returns player to origin segment

---

## Implementation Order

1. 5a: `RoadSegment` data types → `RoadMath.ts` (bezier evaluation, arc-length, tangent sampling)
2. 5b: `RoadGenerator` (PRNG, network, deterministic output)
3. 5c: `RoadMeshBuilder` (ribbon curves, box straights, merged dividers)
4. 5d: `RoadPhysicsMaker` (collider creation, ground plane)
5. 5e: `RoadStreamingManager` (tile-based, Loading/Unloading, throttle)
6. 5f: Integration — 📦 GameApp, NightScene, VehicleController
7. 5g: Tests — 30+ unit tests, 3–5 E2E tests

---

_END OF DESIGN_
