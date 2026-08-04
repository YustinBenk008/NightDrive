# Phase 4 Driver Camera and Placeholder Cabin Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a comfortable first-person driver camera, explicit camera modes, pointer-lock head look, accessibility controls, and a modular late-1980s placeholder cabin with animated instruments.

**Architecture:** Drive a shared `VehicleVisualRoot` from the existing fixed-step interpolation, expose read-only processed vehicle motion state, and compose the driver camera from independently filtered base, look, motion, shake, and FOV layers. Keep camera input, Babylon camera orchestration, cabin geometry, instruments, and debug rendering in separate modules.

**Tech Stack:** TypeScript 6 strict mode, Babylon.js 9.18, Rapier 3D 0.19.3, Vite 8, Vitest 4, Playwright 1.62, DOM Pointer Lock API.

## Global Constraints

- Implement only Phase 4; do not add audio, narrative, interactions, final art, expensive mirrors, persistence, backend, or multiplayer.
- Preserve Phase 3.1 physics tuning and do not let camera code read Rapier internals.
- Use the interpolated visual-root transform for camera and cabin updates.
- Keep vehicle and camera input independent.
- Do not use `any`, `@ts-ignore`, React, external textures, or unlicensed assets.
- Avoid per-frame vector/quaternion/material allocation in update paths.
- Driver mode is the default; debug mode exists only when `import.meta.env.DEV` is true.
- Do not commit or push. This checkout has no `.git` metadata and the user explicitly prohibited commits.

---

### Task 1: Interpolated vehicle visual root and processed motion state

**Files:**

- Create: `src/vehicle/VehicleMotionState.ts`
- Modify: `src/rendering/sync/PhysicsRenderSynchronizer.ts`
- Modify: `src/vehicle/VehicleController.ts`
- Modify: `src/rendering/vehicle/WheelVisualSynchronizer.ts`
- Test: `tests/unit/vehicle/VehicleMotionState.test.ts`
- Test: `tests/unit/vehicle/VehicleController.test.ts`

**Interfaces:**

- Produces `VehicleMotionState`, `zeroVehicleMotionState()`, and `VehicleController.getMotionState()`.
- Produces `VehicleController.getVisualRoot(): TransformNode | null` and `getVisualTransform(): { position: Vec3; rotation: Quat }`.
- `PhysicsRenderSynchronizer` consumes a `TransformNode`, with all interpolation caches stored per instance.

- [ ] **Step 1: Add failing motion-state tests**

Test public behavior through `VehicleController`: zero speed at rest, conversion
`10 m/s -> 36 km/h`, processed steering matching wheel telemetry, finite
longitudinal acceleration, grounded-wheel count, average compression, and
forward/reverse/neutral direction thresholds.

```ts
expect(controller.getMotionState().speedKilometersPerHour).toBeCloseTo(36, 4);
expect(controller.getMotionState().direction).toBe('forward');
expect(Number.isFinite(controller.getMotionState().longitudinalAcceleration)).toBe(true);
```

- [ ] **Step 2: Run the focused tests and confirm RED**

```bash
pnpm exec vitest run tests/unit/vehicle/VehicleMotionState.test.ts tests/unit/vehicle/VehicleController.test.ts
```

Expected: missing motion-state module/method failures.

- [ ] **Step 3: Implement the state contract**

Create:

```ts
export type VehicleDirection = 'forward' | 'reverse' | 'neutral';
export interface VehicleMotionState {
  readonly speedMetersPerSecond: number;
  readonly speedKilometersPerHour: number;
  readonly forwardSpeed: number;
  readonly lateralSpeed: number;
  readonly longitudinalAcceleration: number;
  readonly steeringAngle: number;
  readonly averageSuspensionCompression: number;
  readonly groundedWheelCount: number;
  readonly handbrake: boolean;
  readonly direction: VehicleDirection;
}
```

Update this state in `VehicleController.step(input, dt)` from chassis-local
velocity and processed values. Derive acceleration from the previous fixed-step
forward speed and the supplied fixed `dt`; do not move this calculation into
the render loop.

- [ ] **Step 4: Introduce and synchronize `VehicleVisualRoot`**

Create a `TransformNode('vehicleVisualRoot', scene)` when a scene exists,
parent the chassis mesh to it at local identity, and make
`PhysicsRenderSynchronizer` update the root. Replace module-level interpolation
caches with instance fields. Expose the root and a read-only visual transform.
Keep headless tests supported when `scene` is undefined.

- [ ] **Step 5: Update wheel visual sourcing and verify GREEN**

Make wheel visuals read the interpolated visual transform. Run the command from
Step 2 and then:

```bash
pnpm typecheck
```

Expected: focused tests and typecheck pass.

### Task 2: Central camera/cabin configuration and frame-rate-independent math

**Files:**

- Create: `src/config/cameraConfig.ts`
- Create: `src/config/cabinConfig.ts`
- Create: `src/camera/CameraMath.ts`
- Create: `src/camera/CameraMode.ts`
- Test: `tests/unit/config/cameraConfig.test.ts`
- Test: `tests/unit/config/cabinConfig.test.ts`
- Test: `tests/unit/camera/CameraMath.test.ts`

**Interfaces:**

- Produces `DriverCameraConfig`, `CameraAccessibilityConfig`, `defaultCameraConfig`, `defaultCameraAccessibility`.
- Produces `CabinConfig`, `defaultCabinConfig`, and validated anchor definitions.
- Produces `CameraMode = 'driver' | 'chase' | 'debug'`.
- Produces pure helpers `clampFinite`, `dampingAlpha`, `dampScalar`, `moveTowardExp`, `normalizeQuaternionData`, and `composeQuaternionData`.

- [ ] **Step 1: Write failing camera-math tests**

Cover zero delta, negative/NaN input sanitation, large-delta clamping,
convergence without overshoot, and frame-rate equivalence:

```ts
const sixty = runDamping(60, 1 / 60);
const thirty = runDamping(30, 1 / 30);
expect(thirty).toBeCloseTo(sixty, 6);
```

- [ ] **Step 2: Run CameraMath tests and confirm RED**

```bash
pnpm exec vitest run tests/unit/camera/CameraMath.test.ts
```

- [ ] **Step 3: Implement stable math**

Use `alpha = 1 - Math.exp(-response * clampedDt)` with `dt` clamped to
`[0, 0.1]`. All helpers return finite values and normalized quaternions.

- [ ] **Step 4: Add config validation tests and implementation**

Assert 110-degree yaw, 50/42-degree pitch, `minZ = 0.08`, finite positive
smoothing rates, accessibility intensity in `[0,1]`, steering ratio/limits,
speedometer range, and presence of every required cabin anchor. Implement
fail-fast `validateCameraConfig` and `validateCabinConfig`.

- [ ] **Step 5: Verify Task 2**

```bash
pnpm exec vitest run tests/unit/camera/CameraMath.test.ts tests/unit/config/cameraConfig.test.ts tests/unit/config/cabinConfig.test.ts
pnpm typecheck
```

### Task 3: Head look, limits, and recentering

**Files:**

- Create: `src/camera/CameraInputState.ts`
- Create: `src/camera/HeadLookController.ts`
- Test: `tests/unit/camera/HeadLookController.test.ts`

**Interfaces:**

- Consumes look deltas in pixels, `DriverCameraConfig`, and frame delta.
- Produces `HeadLookState` with current/target yaw/pitch, `recentring`, and `activelyLooking`.
- Exposes `addLookDelta(dx, dy)`, `requestRecenter()`, `update(dt)`, `clearDeltas()`, and `reset()`.

- [ ] **Step 1: Add one failing limit test**

```ts
controller.addLookDelta(1_000_000, -1_000_000);
controller.update(1);
expect(state.targetYaw).toBe(config.yawLimitRightRadians);
expect(state.targetPitch).toBe(config.pitchLimitUpRadians);
```

- [ ] **Step 2: Run and confirm RED**

```bash
pnpm exec vitest run tests/unit/camera/HeadLookController.test.ts
```

- [ ] **Step 3: Implement clamped yaw/pitch and smoothing**

Mouse X changes yaw and mouse Y changes pitch with configurable sensitivity.
Sanitize non-finite deltas. Current values damp independently toward targets.

- [ ] **Step 4: Add recentering tests, then implementation**

Cover positive/negative yaw, pitch, variable delta, delayed auto-recenter,
suppression while actively looking, convergence, and no instant snap. Manual
recenter sets targets to zero and uses `recenterSpeed` until convergence.

- [ ] **Step 5: Verify Task 3**

```bash
pnpm exec vitest run tests/unit/camera/HeadLookController.test.ts
```

### Task 4: Secondary motion, deterministic shake, and transform composition

**Files:**

- Create: `src/camera/CameraMotionController.ts`
- Create: `src/camera/CameraShakeController.ts`
- Create: `src/camera/CameraTransformComposer.ts`
- Test: `tests/unit/camera/CameraMotionController.test.ts`
- Test: `tests/unit/camera/CameraShakeController.test.ts`
- Test: `tests/unit/camera/CameraTransformComposer.test.ts`

**Interfaces:**

- `CameraMotionController.update(motionState, accessibility, dt): CameraMotionState`.
- `CameraShakeController.update(motionState, accessibility, elapsed, dt): CameraShakeState`.
- `composeDriverCameraTransform(base, seat, look, motion, shake, out): CameraTransform`.

- [ ] **Step 1: RED/GREEN acceleration and braking motion**

Test positive acceleration creates limited backward pitch/offset, negative
acceleration creates limited forward pitch/offset, and zero intensity returns
zero secondary motion. Implement only these channels and verify.

- [ ] **Step 2: RED/GREEN corner roll and reduced motion**

Test opposite lateral velocities produce opposite roll, all outputs stay
inside config clamps, and reduced motion scales pitch/roll/offset and disables
dynamic FOV. Implement with independent exponential filters.

- [ ] **Step 3: RED/GREEN deterministic shake**

Assert equal time/state produces equal shake, no grounded wheels produces zero,
disabled vibration produces zero, high values remain clamped, and sequential
times vary continuously. Use fixed sine frequencies/phases and reusable scalar
state; do not call `Math.random()`.

- [ ] **Step 4: RED/GREEN transform composition**

Assert identity base plus seat gives seat world position, yaw/pitch compose in
the documented order, pitch/roll/shake alter the expected axes, and final
quaternion norm is 1. Implement data-only quaternion/vector math without
Babylon/WebGL.

- [ ] **Step 5: Verify Task 4**

```bash
pnpm exec vitest run tests/unit/camera/CameraMotionController.test.ts tests/unit/camera/CameraShakeController.test.ts tests/unit/camera/CameraTransformComposer.test.ts
```

### Task 5: Camera input, pointer lock, and state-driven overlay

**Files:**

- Create: `src/camera/CameraInputManager.ts`
- Create: `src/ui/CameraControlsOverlay.ts`
- Modify: `src/ui/styles.css`
- Modify: `index.html`
- Test: `tests/unit/camera/CameraInputManager.test.ts`
- Test: `tests/unit/ui/CameraControlsOverlay.test.ts`

**Interfaces:**

- `CameraInputManager.poll(): CameraInputState` consumes one-frame command pulses.
- `CameraInputManager.setMode(mode)` controls whether canvas click requests pointer lock.
- `CameraControlsOverlay.update({ mode, pointerLocked, reducedMotion, vibrationEnabled, error })` updates DOM only when serialized state changes.

- [ ] **Step 1: Write pointer-lock lifecycle tests with DOM stubs**

Test canvas click requests lock only in driver mode, `mousemove` accumulates
movement only while locked, poll consumes deltas and command pulses, blur/
visibility/mode change clear deltas, pointer-lock error is exposed, and dispose
removes listeners.

- [ ] **Step 2: Run and confirm RED**

```bash
pnpm exec vitest run tests/unit/camera/CameraInputManager.test.ts
```

- [ ] **Step 3: Implement `CameraInputManager`**

Use `event.code` for `KeyC`, `KeyV`, `F4`, `F5`, `KeyM`, and `KeyN`; ignore
repeat; never prevent vehicle WASD input. Subscribe to `pointerlockchange`,
`pointerlockerror`, `mousemove`, `blur`, and `visibilitychange`. Preserve head
orientation by emitting no synthetic look delta on reacquisition.

- [ ] **Step 4: RED/GREEN overlay behavior**

Add `#camera-controls` to `index.html`. Test Spanish prompt visibility only for
unlocked driver mode and text/state changes for reduced motion and vibration.
Implement semantic buttons plus keyboard hints; do not update `innerHTML` when
state is unchanged.

- [ ] **Step 5: Verify Task 5**

```bash
pnpm exec vitest run tests/unit/camera/CameraInputManager.test.ts tests/unit/ui/CameraControlsOverlay.test.ts
pnpm lint
```

### Task 6: Driver, chase, debug, and camera manager

**Files:**

- Create: `src/camera/DriverCameraController.ts`
- Create: `src/camera/ChaseCameraController.ts`
- Create: `src/camera/CameraManager.ts`
- Modify: `src/rendering/camera/DebugCameraController.ts`
- Test: `tests/unit/camera/CameraManager.test.ts`

**Interfaces:**

- `CameraManager.update(input, visualTransform, motionState, dt)` updates only the active game controller.
- Exposes `getMode()`, `getMetrics()`, `resetFilters()`, and `dispose()`.
- `DebugCameraController.activate(canvas)`/`deactivate(canvas)` explicitly attach/detach Babylon controls.

- [ ] **Step 1: Add failing mode-transition tests**

Use small camera/controller fakes to assert initial driver mode, C driver/chase
round-trip, F4 debug only when enabled, previous game mode restoration, one
active Babylon camera, input mode propagation, no physics/state mutation, and
filter reset on reset without mode change.

- [ ] **Step 2: Run and confirm RED**

```bash
pnpm exec vitest run tests/unit/camera/CameraManager.test.ts
```

- [ ] **Step 3: Implement driver and chase controllers**

Create the game `UniversalCamera` with cleared Babylon inputs, configured FOV
and clipping. Driver uses composer outputs and independently smooths the visual
base. Chase applies configured local offset and target using `dampingAlpha`,
with no head-look/motion/shake channels.

- [ ] **Step 4: Implement manager and explicit debug activation**

Centralize `scene.activeCamera`. Driver/chase share the game camera; debug uses
the existing camera and attaches controls only while active. Mode changes clear
mouse deltas, preserve vehicle input, and reset only camera-base filters needed
to prevent extreme jumps.

- [ ] **Step 5: Verify Task 6**

```bash
pnpm exec vitest run tests/unit/camera/CameraManager.test.ts
pnpm typecheck
```

### Task 7: Cabin anchors, materials, shell, and visibility

**Files:**

- Create: `src/rendering/vehicle/CabinAnchorPoints.ts`
- Create: `src/rendering/vehicle/CabinMaterials.ts`
- Create: `src/rendering/vehicle/DashboardVisual.ts`
- Create: `src/rendering/vehicle/VehicleCabinVisual.ts`
- Modify: `src/rendering/vehicle/WheelVisualSynchronizer.ts`
- Test: `tests/unit/rendering/CabinAnchorPoints.test.ts`

**Interfaces:**

- Produces typed `CabinAnchorName` and `CabinAnchorRegistry` with `get(name): TransformNode`.
- `VehicleCabinVisual` exposes root, anchors, `setDriverVisibility(driver)`, `update(motion, input, dt)`, and `dispose()`.
- Wheel visuals expose `setVisible(visible)`.

- [ ] **Step 1: RED/GREEN anchor data contract**

Test exact presence and uniqueness of driver camera, steering wheel,
speedometer, tachometer, radio, clock, three mirrors, note, map, dog figure,
gear lever, handbrake, passenger seat, and rear-seat anchors. Validate all
coordinates are finite and remain inside broad sedan bounds.

- [ ] **Step 2: Create shared cabin materials**

Build one material set per cabin: charcoal dash, faded upholstery, dark radio,
muted metal, amber emissive instruments, green indicator, red warning, paper,
mirror, and hood paint. No textures or material creation in update methods.

- [ ] **Step 3: Build dashboard and cabin shell**

Use boxes/cylinders/torus/planes under `CabinRoot` for dashboard, console, radio,
clock, windshield frame, A-pillars, partial roof, hood, driver seat, mirror,
note/photo, map, and dog figure. Use the config dimensions and anchor nodes;
do not hard-code world coordinates.

- [ ] **Step 4: Implement per-mode visibility**

Driver mode hides the provisional chassis exterior and wheel meshes while cabin
and hood remain visible. Chase/debug show exterior and wheels. Never disable
the shared visual root because that would hide the cabin.

- [ ] **Step 5: Verify Task 7**

```bash
pnpm exec vitest run tests/unit/rendering/CabinAnchorPoints.test.ts
pnpm typecheck
```

### Task 8: Steering wheel, speedometer, estimated tachometer, and indicators

**Files:**

- Create: `src/rendering/vehicle/SteeringWheelMath.ts`
- Create: `src/rendering/vehicle/SteeringWheelVisual.ts`
- Create: `src/rendering/vehicle/InstrumentMath.ts`
- Create: `src/rendering/vehicle/EstimatedEngineSpeedSource.ts`
- Create: `src/rendering/vehicle/InstrumentClusterVisual.ts`
- Test: `tests/unit/rendering/SteeringWheelMath.test.ts`
- Test: `tests/unit/rendering/InstrumentMath.test.ts`

**Interfaces:**

- `computeSteeringWheelTarget(processedSteeringAngle, ratio, maxAngle): number`.
- `speedometerNeedleAngle(speedKilometersPerHour, config): number`.
- `EstimatedEngineSpeedSource.getEstimatedRpm(motion, throttle): number`.
- Visual classes update existing meshes without allocations.

- [ ] **Step 1: RED/GREEN steering-wheel math**

Test zero, positive/negative maximum, ratio multiplication, clamp, and
frame-rate-independent smoothed return. Implement pure math, then create a
three-spoke torus/cylinder wheel at the steering anchor. Drive it from
`VehicleMotionState.steeringAngle`, never raw input.

- [ ] **Step 2: RED/GREEN speedometer mapping**

Test zero, midpoint, max, negative, and overflow speed. Map the already
computed `speedKilometersPerHour` to a clamped needle angle.

- [ ] **Step 3: RED/GREEN provisional tachometer source**

Test idle floor, speed/throttle response, reverse handling, finite clamp, and
source replacement through the interface. Name telemetry and labels as
estimated RPM, not simulated engine RPM.

- [ ] **Step 4: Build instrument cluster and indicators**

Create two recessed gauge faces, reusable needle meshes, amber emissive marks,
green headlight indicator, red handbrake indicator, and forward/neutral/reverse
indicator. Update mesh visibility/rotation only.

- [ ] **Step 5: Verify Task 8**

```bash
pnpm exec vitest run tests/unit/rendering/SteeringWheelMath.test.ts tests/unit/rendering/InstrumentMath.test.ts
pnpm typecheck
```

### Task 9: Cabin debug geometry and camera telemetry

**Files:**

- Create: `src/debug/CabinDebugRenderer.ts`
- Create: `src/debug/CameraDebugMetrics.ts`
- Modify: `src/debug/DebugPanel.ts`

**Interfaces:**

- `CabinDebugRenderer.toggle()`, `update()`, `isEnabled()`, and `dispose()`.
- `buildCameraDebugMetrics(cameraMetrics): Record<string, string>`.

- [ ] **Step 1: Implement rate-limited metric formatting**

Create pure formatting for mode, pointer lock, current/target yaw/pitch, seat,
acceleration pitch, braking pitch, curve roll, shake magnitude, FOV, reduced
motion, vibration, smoothing, and near/far clip. Keep DebugPanel's existing
one-second DOM update cadence.

- [ ] **Step 2: Implement F5 cabin debug visuals**

Create markers, RGB local axes, simple cabin bounds, eye/steering/dashboard
points, and label planes using dynamic textures only in development. Allocate
once at construction and toggle visibility; no per-frame mesh creation.

- [ ] **Step 3: Update debug help text and verify**

Include `C`, `V`, `F4`, `F5`, `M`, and `N`. Run:

```bash
pnpm lint
pnpm typecheck
```

### Task 10: Integrate Phase 4 orchestration into `GameApplication`

**Files:**

- Create: `src/app/VehiclePresentation.ts`
- Modify: `src/app/GameApplication.ts`
- Modify: `src/vehicle/VehicleController.ts`
- Modify: `src/rendering/scene/NightScene.ts`
- Test: `tests/unit/app/VehiclePresentation.test.ts`

**Interfaces:**

- `VehiclePresentation` owns wheel visuals, cabin, camera manager, camera input,
  overlay, and cabin debug renderer.
- `GameApplication` supplies interpolated vehicle transform, motion state,
  wheel state, and frame delta; it does not orchestrate their internals.

- [ ] **Step 1: Add failing presentation-order tests**

With fakes, assert update order: interpolate already completed, wheels, cabin,
instruments, camera, debug. Assert reset calls presentation filter reset and
dispose releases every owned component exactly once.

- [ ] **Step 2: Run and confirm RED**

```bash
pnpm exec vitest run tests/unit/app/VehiclePresentation.test.ts
```

- [ ] **Step 3: Implement `VehiclePresentation` and simplify application fields**

Move camera/cabin/wheel coordination and F2/F3/F4/F5/C/V/M/N handling out of
`GameApplication`. Keep physics stepping and vehicle input there. Initial mode
is driver. Add a weak cabin light or emissive-only lighting through the cabin
module; do not alter exterior physics.

- [ ] **Step 4: Enforce render order**

After fixed steps: apply vehicle interpolation, then update presentation, then
headlights/telemetry/debug, then render. Remove the old `chaseCam` boolean and
`updateChaseCamera` method.

- [ ] **Step 5: Replace duplicate render-loop telemetry**

Use `VehicleMotionState` for speed, acceleration, direction, steering, and
instrument data. Merge `CameraDebugMetrics` into existing debug output.

- [ ] **Step 6: Verify Task 10**

```bash
pnpm exec vitest run tests/unit/app/VehiclePresentation.test.ts
pnpm test
pnpm typecheck
pnpm lint
```

### Task 11: Extend E2E coverage and inspect the rendered cabin

**Files:**

- Modify: `tests/e2e/vehicle.spec.ts`
- Create: `tests/e2e/camera.spec.ts`

**Interfaces:**

- Observes stable debug metrics and named Babylon meshes through the rendered app.

- [ ] **Step 1: Add driver-mode and cabin E2E tests**

Assert application state `running`, metric `cameraMode = driver`, visible named
cabin mesh/root, pointer prompt, no page errors, and configured clipping.

- [ ] **Step 2: Add camera-control E2E tests**

Test `C` driver/chase/driver, `V` convergence after non-zero look where pointer
lock is available, `F4` debug round-trip in dev, `M` reduced-motion state, and
`N` vibration state. If Chromium refuses pointer lock, record that branch and
assert the unit-tested controller interface instead of claiming a lock pass.

- [ ] **Step 3: Add instrument and regression E2E tests**

Hold W until speedometer telemetry increases, steer until wheel-angle telemetry
changes, verify the visual steering metric changes, then press R and confirm
stable driver mode near spawn.

- [ ] **Step 4: Run E2E and inspect screenshots**

```bash
pnpm test:e2e
```

Capture driver/chase/debug screenshots for manual visual inspection; do not add
binary screenshots to source unless the project already tracks them.

### Task 12: Documentation, mandatory gates, and manual validation

**Files:**

- Modify: `README.md`
- Modify: `ROADMAP.md`
- Modify: `CHANGELOG.md`
- Create: `docs/camera/driver-camera.md`
- Create: `docs/art-pipeline/cabin-placeholder.md`
- Modify: `docs/architecture/core-modules.md`

**Interfaces:**

- Documents the implemented controls, hierarchy, update order, limits,
  accessibility, provisional-art replacement boundaries, and known limits.

- [ ] **Step 1: Update user-facing project documents**

README lists pointer lock, C/V/F4/F5/M/N and driver default. ROADMAP marks Phase
3, 3.1, and 4 complete only after verification and identifies audio/basic HUD
as next. CHANGELOG records camera, cabin, input, accessibility, instruments,
tests, and real limitations.

- [ ] **Step 2: Write camera and cabin technical docs**

Document exact transform hierarchy, config values, input lifecycle, smoothing,
motion channels, reduced motion, update order, named anchors, approximate cabin
dimensions, placeholder materials, and what Blender will replace.

- [ ] **Step 3: Run the mandatory commands exactly**

```bash
pnpm install
pnpm format:fix
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm test:e2e
```

Record exit status, test counts, browser limitations, deprecation notices, and
the existing bundle-size warning. Re-run verification after any correction.

- [ ] **Step 4: Perform manual browser validation**

Inspect driver/chase/debug and report road visibility, clipping, dashboard
readability, steering position, left/right/back look, recentering, acceleration,
braking, curve response, shake, reduced motion, mode switching, reset stability,
and cabin debug anchors. Separate objective visual checks from subjective human
comfort, which requires the user's playtest.

- [ ] **Step 5: Inspect final scope and stop at Phase 4**

Confirm no audio, narrative, interactions, final assets, render-to-texture
mirrors, backend, or physics retuning entered the change. Because there is no
Git metadata, inspect exact modified paths, search for debug instrumentation,
and report the inability to provide a Git diff or commit.
