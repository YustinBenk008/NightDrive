# Procedural Road Generator &mdash; Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the hardcoded 6-segment axis-aligned road network with a seed-based procedural road generator that produces straight and curved segments connected in a frontier-based network, rendered via Babylon.js ribbons and boxes, with Rapier colliders, and streamed via a tile-based system to support unbounded driving.

**Architecture:** A data-only generator produces `RoadSegment[]` from a seed. A rendering module converts segments to merged meshes per tile. A physics module creates `.cuboid` or `.trimesh` colliders. A streaming manager loads/unloads tiles based on player position.

**Tech Stack:** TypeScript 6 strict, Babylon.js 9.18, Rapier 3D 0.19.3, Vite 8, Vitest 4, Playwright 1.62.

## Global Constraints

- Do not add audio, narrative, final art, mirrors, persistence, backend, or multiplayer.
- Preserve Phase 3-4 physics and camera architecture. Do not let road code read Rapier or camera internals outside defined interfaces.
- Keep vehicle and road generation independent and tests reusable.
- Do not use `any`, `@ts-ignore`, React, external map/texture, or stale unlicensed assets.
- Avoid per-frame vector/quaternion/material in roads as well. All generation is done once, or as tiles enter a loading cycle.
- Do not commit or push. This checkout has no `.git` metadata, and committing changes is explicitly prohibited.
- Generate only geometry; no elevation change in v1.

---

### Task 1: New road data types and Bezier math

**Files:**

- Create: `src/road/RoadSegment.ts`
- Create: `src/road/RoadMath.ts`
- Test: `tests/unit/road/RoadMath.test.ts`

**Interfaces:**

- Produces `RoadSegment` interface, `RoadType`, `MarkingMode`, `Vec3` (reusing export from `VehicleMath` where possible).
- `RoadMath.ts` exports: `sampleBezier(controlPoints, t)`, `computeArcLength(controlPoints, samples)`, `computeTangent(controlPoints, t)`, `pointOnRoad(x,z, segments, margin)`.

- [ ] **Step 1: Add failing math tests**

Test:

- Bezier evaluation at `t=0` returns `point[0]`, at `t=1` returns `point[-1]`.
- Arc length ≈ 0 for single point, ≥ 0 for samplePoints >= 2.
- Tangent at midpoint for straight segment faces from start to end.
- Tangent at start/end faces toward P1 and P2 respectively.

- [ ] **Step 2: Typecheck and confirm RED**

```bash
pnpm exec vitest run tests/unit/road/RoadMath.test.ts
```

- [ ] **Step 3: Implement `RoadMath.ts`**

Implement: `sampleBezier(cp: readonly Vec3[], t: number): Vec3` (for cubic and up to 4 points for simpler ones) — real de Casteljau (recursive or iterative).
Implement: `computeArcLength(cp, steps: number)` — sample Bezier at `steps` points, sum chord distances.
Implement: `startTangent(cp)` / `endTangent(cp)` — tangent vector.
Implement: `isOnRoad(x, z, segments, margin)` — test against list of road segments.

- [ ] **Step 4: Run all unit tests and confirm GREEN**

```bash
pnpm exec vitest run tests/unit/road/
```

---

### Task 2: Procedural road generation engine

**Files:**

- Create: `src/road/RoadGenerator.ts`
- Create: `tests/unit/road/RoadGenerator.test.ts`

**Interfaces:**

- Produces `RoadNetwork` from `ProceduralConfig` with deterministic PRNG.

- [ ] **Step 1: Add failing generation tests**

Test:

- Same seed produces identical segment orders, counts, start/end positions.
- Different seeds produce different networks.
- All segments have 'width=8', centerXZ positions in consistent range bounds.
- At least 2 segments exist for minimum config.

- [ ] **Step 2: Run focused tests and confirm RED**

```bash
pnpm exec vitest run tests/unit/road/RoadGenerator.test.ts
```

- [ ] **Step 3: Supply generator implementation**

1. Include a `seededPRNG` from `src/some` imported from `NightScene` or duplicate.
2. Core generate loop: maintain "frontier" list of `(position: Vec3, tangent: Vec3)`.
3. For each neighborhood point, push:  
   a. Straight ahead (length = `length + segLength`)
   b. If PRNG < curveProb, add a curve (angle from PRNG, radius from PRNG). Compute only 4 Bezier control points.
   c. If PRNG < junctionProb, branch to create 3 arm points (T-junction) into frontier.
4. Terminate when `segments.length >= maxSegments`.
5. Build each segment with startPoint, endPoint, startTangent, endTangent.

- [ ] **Step 4: Run all unit tests**

```bash
pnpm typecheck && pnpm lint && pnpm test
```

---

### Task 3: Road mesh builder (Babylon.js ribbons + boxes)

**Files:**

- Create: `src/road/RoadMeshBuilder.ts`
- Create: `tests/unit/road/RoadMeshBuilder.test.ts`

- [ ] **Step 1: Add failing mesh tests**

Test a straight segment:

- if type='straight' → width, height, length produce `CreateBox` with standard sizing.
  Test a curve segment:
- type='curve' → produce a `CreateRibbon`.

- [ ] **Step 2: Run focused tests (RED)**

- [ ] **Step 3: Implement mesh builder**

```
RoadMeshBuilder.createStraight(segment): Mesh
    → MeshBuilder.CreateBox(...width x 8 ... x segment.length x ...).position(seg.pos)
RoadMeshBuilder.createCurve(segment): Mesh
    → sample 32 points along the bezier curve
    → Create left/right edge vertices at ±halfWidth from center
    → CreateRibbon(left,center,right) with road material.
RoadMeshBuilder.createDividers(segments[]): Mesh
    → single merged mesh for all dashes.
```

- [ ] **Step 4: Confirm tests pass**

---

### Task 4: Collider/Physics integration

**Files:**

- Create: `src/road/RoadPhysicsMaker.ts`
- Create: `tests/unit/road/RoadPhysicsMaker.test.ts`

- [ ] **Step 1: Add failing physics tests**

Test:

- Straight segment creates cuboid collider ≥ Road segment dimensions.
- Curve segment creates tri-mesh collider matches the full curve centre... vertices are correct.

- [ ] **Step 2: Run focused tests and confirm RED**

- [ ] **Step 3: Implement physical maker**

Constructor: `RoadPhysicsMaker(rapierModule: RAPIER)` (dependency injection for testability).

```
makeCollider(segment, world): RigidBody
    if 'straight': colliderDesc.cuboid(...halfWidth...) → create static rigid body.
    if 'curve':   extract control points, fit trimesh from vertices & indices with CreateTrimesh.
```

The ground plane: `makeGround(body, extent)` → single-large cuboid collider → ground body. This returns the rigid body ID for streaming updates.

- [ ] **Step 4: Test** + verify segment collide count matches expectation.

---

### Task 5: Tile-based streaming manager

**Files:**

- Create: `src/road/RoadStreamingManager.ts`
- Create: `tests/unit/road/RoadStreamingManager.test.ts`

- [ ] **Step 1: Add failing streaming tests**

Test:

- At distance 150 (within 200 radius), 0 tiles preloaded; after update, tiles within range are created.
- At distance 350 (>radius 300), tiles are unloaded (removed from physics, mesh kept, counting).

- [ ] **Step 2: Focused tests — RED**

- [ ] **Step 3: Implement streaming manager**

```
RoadStreamingManager(config):
    tileMap: Map<number, RoadTicket[]>
    loadedTilesLoaded Set<(x,y)>
    load tile: iterate segments within tile bounds, call meshPhysics, add to tile's mesh/body collection.
    unload tile: dispose collider, remove from physics, destroy mesh + merge
    per frame loading: top 2 entering tiles are loaded, 2 exit tiles are unloaded.
```

- [ ] **Step 4: Tests GREEN**

---

### Task 6: Integration — Glue into GameApplication, NightScene, VehicleController

**Files to modify:**

- `src/app/GameApplication.ts`
- `src/rendering/scene/NightScene.ts`
- `src/config/roadConfig.ts` → add fallback and deprecation comment
- `src/rendering/lifecycle/DisposableStore.ts` (no change, just use it)
- `src/vehicle/VehicleController.ts` — override spawn position
- `ROADMAP.md` — add Phase 5 status

**Files to possibly delete (safe, after replacement):**

- (none — keep old `defaultRoadNetwork` for tests until new code passes all tests).

- [ ] **Step 1: Adjust NightScene to accept external RoadSegment[]**

In `NightScene.create`, replace`defaultRoadNetwork` references with a `segments: readonly` into class:

```ts
static create(engine, graphicsConfig, sceneConfig?, roadSegments?: RoadSegment[]): NightScene
```

If `roadSegments` isn't provided initial fallback to `defaultNetwork`.

Change `addRoads()`, `addDividers()`, `addStreetLamps()`, `addTrees()` methods to accept `segment[]` param.

- [ ] **Step 2: Adjust GameApplication to generate roads**

In `initialize()`:

```
createPhysics() → world
→ roadConfig = config.rh.load(pathTo `${DEFAULT_CONFIG}…)
→ network = generateRoadNetwork(configFrom`gameConfig.proceduralRoadConfig)
→ groundBody = createGroundPlane(world, 400)
→ physics maker.use(road sourced) from ~
→ streamingManager resolver with meshing
→ NightScene.set(roadSegments) → that`
→ VehicleSpawn = __spawnPosΔ` from FirstSegment.startPoint + offsetY
```

- [ ] **Step 3: Update Streaming Assets on Frame**

In `renderLoop`, after physics:

```
roadStreamingManager.update(vehicleMotion.position)
```

- [ ] **Step 4: Lint + typecheck + build**

```bash
pnpm typecheck && pnpm lint && pnpm build && pnpm test
```

---

### Task 7: E2E tests for generator integration

**Files:**

- Update: `tests/e2e/vehicle.spec.ts` or create `tests/e2e/roads.spec.ts`

- [ ] **Step 1: E2E Vehicle starts on road**

```ts
test('vehicle spawns on road segment', async () => {
  await page.waitForSelector('#game-canvas', { visible: ... });
  // increase speed, measure start position and direction
  expect position.y is not 0?? (north of origin).
});
```

- [ ] **Step 2: Player can drive continuous road**

```ts
test('can drive along generated road', async () => {
  // Accelerate forward; check camera mode starts at driver, direction > 0
});
```

- [ ] **Step 3: R-key resets to origin road**

````ts
test('can reset to origin', async () => {
  // press R, position getState to original)`
});

- [ ] **Step 4: Final CI/ test run**

```bash
pnpm typecheck && pnpm lint && pnpm test && pnpm test:e2e && pnpm build
````

- [ ] **Step 5: Update ROADMAP.md**

Mark any partial new phases in the ROADMAP.

---

## Completion checklist

- [ ] All unit tests pass `(25+ road tests)`
- [ ] E2E passes
- [ ] typecheck/lint/build succeed
- [ ] Seed determinism is verified
- [ ] No crash splitting logic
- [ ] Performance: 200-forecast kept
- [ ] Docs/README updated

---

_End of tasks._
