# Physics Corrections Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Correct position-dependent wheel forces, apply the configured chassis center of mass, and make all physics timing use one fixed configuration.

**Architecture:** Keep the raycast-wheel controller intact. Make point-velocity inputs explicitly COM-relative, let the fixed-step controller supply its own timestep to callbacks, apply mass properties and Rapier integration timing at construction, and remove the unused duplicate physics config.

**Tech Stack:** TypeScript 6, Rapier 3D 0.19.3, Babylon.js 9, Vitest 4, Playwright.

## Global Constraints

- Preserve the current driving controls and default 60 Hz simulation.
- Do not retune springs, tires, engine, brakes, steering, or assists.
- Use `defaultPhysicsConfig` as the only runtime physics source of truth.
- Add regression coverage before each production correction.
- The checkout has no `.git` metadata, so use local verification checkpoints instead of commits.

---

### Task 1: Make wheel point velocities translation invariant

**Files:**

- Modify: `src/vehicle/VehicleMath.ts`
- Modify: `src/vehicle/VehicleController.ts`
- Test: `tests/unit/vehicle/VehicleMath.test.ts`
- Test: `tests/unit/vehicle/VehicleController.test.ts`

**Interfaces:**

- Consumes: `RigidBody.worldCom(): Vector` and existing `Vec3` helpers.
- Produces: `pointVelocity(linvel, angvel, offsetFromCenterOfMass): Vec3`.

- [ ] **Step 1: Write failing tests**

Add a `VehicleMath` test showing that the same COM-relative offset produces the
same velocity regardless of the body's world translation. Add a controller
scenario that places otherwise identical bodies at `x = 0` and `x = 20`, gives
both the same linear and angular velocity, calls one vehicle step, and expects
matching per-wheel forward/lateral speeds and tire forces.

- [ ] **Step 2: Run the focused tests and confirm failure**

Run:

```bash
pnpm exec vitest run tests/unit/vehicle/VehicleMath.test.ts tests/unit/vehicle/VehicleController.test.ts
```

Expected: the translated controller scenario fails because absolute contact
coordinates enter `omega x point`.

- [ ] **Step 3: Implement the minimal correction**

Rename the third `pointVelocity` parameter to `offsetFromCenterOfMass` and fix
its documentation. In `VehicleController.step`, read `body.worldCom()` once,
construct `anchorOffset = anchorWorld - worldCom` and
`contactOffset = contactPoint - worldCom`, and pass those offsets into
`pointVelocity`.

- [ ] **Step 4: Run the focused tests and confirm they pass**

Run the command from Step 2. Expected: both files pass.

### Task 2: Apply the configured center of mass

**Files:**

- Modify: `src/vehicle/VehicleController.ts`
- Test: `tests/unit/vehicle/VehicleController.test.ts`

**Interfaces:**

- Consumes: `VehicleConfig.body.centerOfMassOffset`.
- Produces: Rapier collider mass properties whose `RigidBody.localCom()` equals the configured offset.

- [ ] **Step 1: Write the failing COM assertion**

Construct a controller with the default config and assert that
`controller.getBody().localCom()` equals `{ x: 0, y: -0.42, z: 0 }`.

- [ ] **Step 2: Run the controller test and confirm failure**

```bash
pnpm exec vitest run tests/unit/vehicle/VehicleController.test.ts
```

Expected: `localCom().y` is `0` instead of `-0.42`.

- [ ] **Step 3: Set explicit cuboid mass properties**

Replace `ColliderDesc.setMass` with `ColliderDesc.setMassProperties`. Compute
principal cuboid inertia for full dimensions:

```ts
const inertia = {
  x: (mass * (height * height + length * length)) / 12,
  y: (mass * (width * width + length * length)) / 12,
  z: (mass * (width * width + height * height)) / 12,
};
```

Pass the configured COM and identity inertia-frame quaternion.

- [ ] **Step 4: Run the controller test and confirm it passes**

Run the command from Step 2. Expected: all controller scenarios pass.

### Task 3: Make substep timing independent of render FPS

**Files:**

- Modify: `src/physics/PhysicsStepController.ts`
- Modify: `src/app/GameApplication.ts`
- Test: `tests/unit/physics/PhysicsStepController.test.ts`

**Interfaces:**

- Produces: `advance(frameDelta, step: (fixedDt: number) => void)`.
- `GameApplication` consumes the callback argument and passes it to `VehicleController.step`.

- [ ] **Step 1: Write failing callback-timestep tests**

Record every callback argument while advancing at 30 FPS, 60 FPS, and 120 FPS.
Assert every executed callback receives exactly `1 / 60`, and that accumulated
callback time depends on executed simulation steps rather than frame delta.

- [ ] **Step 2: Run the focused test and confirm failure**

```bash
pnpm exec vitest run tests/unit/physics/PhysicsStepController.test.ts
```

Expected: the callback currently receives no timestep.

- [ ] **Step 3: Pass the fixed timestep through the callback**

Change the callback type to `(fixedDt: number) => void`, invoke it as
`step(this.fixedDt)`, and update `GameApplication` to call
`vehicle.step(input, fixedDt)` inside the accumulator callback.

- [ ] **Step 4: Run the focused test and confirm it passes**

Run the command from Step 2. Expected: all timestep-controller tests pass.

### Task 4: Synchronize Rapier with the configured timestep

**Files:**

- Modify: `src/physics/PhysicsWorld.ts`
- Create: `tests/unit/physics/PhysicsWorld.test.ts`

**Interfaces:**

- Consumes: `PhysicsConfig.fixedTimestep`.
- Produces: `PhysicsWorld.getRaw().timestep` equal to that value.

- [ ] **Step 1: Write the failing world-timestep test**

Initialize Rapier, create a `PhysicsWorld` with `fixedTimestep: 1 / 120`, and
assert its raw timestep is close to `1 / 120`. Dispose the world afterward.

- [ ] **Step 2: Run the focused test and confirm failure**

```bash
pnpm exec vitest run tests/unit/physics/PhysicsWorld.test.ts
```

Expected: Rapier reports its default timestep near `1 / 60`.

- [ ] **Step 3: Apply the configured timestep**

Immediately after constructing the Rapier world, assign:

```ts
world.timestep = config.fixedTimestep;
```

- [ ] **Step 4: Run the focused test and confirm it passes**

Run the command from Step 2. Expected: the new test passes.

### Task 5: Remove duplicate configuration and align documentation

**Files:**

- Modify: `src/config/gameConfig.ts`
- Modify: `tests/unit/config/gameConfig.test.ts`
- Modify: `docs/physics/timestep.md`

**Interfaces:**

- Produces: `GameConfig` without a physics block; `defaultPhysicsConfig` remains authoritative.

- [ ] **Step 1: Update the config contract test**

Remove assertions for `defaultGameConfig.physics` and assert the remaining
debug, rendering, and audio defaults only.

- [ ] **Step 2: Remove the unused physics config block**

Delete `GameConfig.physics` and `defaultGameConfig.physics`. Confirm with:

```bash
rg -n "defaultGameConfig\.physics|maxStepsPerFrame" src tests
```

Expected: no matches.

- [ ] **Step 3: Correct the timestep documentation**

Change `Max steps per frame: 10` to `Max steps per frame: 8` and state that
Rapier receives the same configured fixed timestep as the accumulator.

- [ ] **Step 4: Run config and physics tests**

```bash
pnpm exec vitest run tests/unit/config/gameConfig.test.ts tests/unit/config/physicsConfig.test.ts tests/unit/physics
```

Expected: all selected tests pass.

### Task 6: Full verification

**Files:**

- Verify all modified source, test, and documentation files.

- [ ] **Step 1: Run all unit tests**

```bash
pnpm test
```

Expected: zero failed tests.

- [ ] **Step 2: Run static checks and production build**

```bash
pnpm lint
pnpm format
pnpm build
```

Expected: all commands exit successfully. The existing bundle-size warning is non-blocking.

- [ ] **Step 3: Run browser tests**

```bash
pnpm test:e2e
```

Expected: all Playwright tests pass; opening local port 5173 may require sandbox approval.

- [ ] **Step 4: Inspect the final scope**

Use `find`, `rg`, and direct file inspection because this checkout lacks Git
metadata. Confirm no unrelated source files changed and no debug instrumentation
or temporary harnesses remain.
