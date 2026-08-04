# Changelog

## 0.0.6 (2026-08-04) — Technical correction & audit (Phases 0–4)

### Audit

- **docs/audit-2026-08-04.md**: full classification of Lote 1–5 findings (confirmed / already fixed / partially fixed / not reproducible / not advisable / future recommendation) against the current codebase (baseline 412 tests, single 3.69 MB bundle).

### Lote 1 — Stability, cleanup, CI

- **`GameApplication.releaseResources()`**: single, guarded, reverse-construction teardown. Every owned resource (render loop, Babylon engine/scene, Rapier world, vehicle, input, presentation, debug renderers, audio, DOM listeners) is disposed individually so a disposal error never masks the original error.
- **`GameApplication.dispose()`**: now idempotent (guarded by a `disposed` flag) and safe on a partially-initialized instance. All internal references are nulled after teardown.
- **`GameApplication.fail()`**: releases partially-constructed resources on any init failure instead of leaking them.
- **`ApplicationState`**: `booting → disposed` and `loading → disposed` are now valid transitions, so dispose can run in any state.
- **`src/main.ts`**: `hot.dispose` is registered **before** initialization and `app.dispose()` runs on the bootstrap error path, so HMR/failed loads never leak the engine loop.
- **CI** (`.github/workflows/ci.yml`): installs Playwright Chromium, runs `pnpm test:e2e` after build, uploads `test-results/`/`playwright-report/` on failure, and runs `pnpm format:check`.
- **`playwright.config.ts`**: `retries: CI ? 2 : 0`, `trace: retain-on-failure`, `screenshot: only-on-failure`, HTML report.
- **`.gitignore`**: ignores `test-results/`, `playwright-report/`, `coverage`.
- **`package.json`**: adds `format:check`.
- **Tests**: `tests/unit/app/GameApplication.test.ts` (dispose idempotency, dispose on never-initialized instance, partial-init cleanup, no render loop after failure) + `ApplicationState` dispose transitions. Formatting fixed across pre-existing docs.

### Lote 2 — Render performance

- **`WheelDebugRenderer`**: materials created once in the constructor; markers are a fixed pool of one sphere per wheel repositioned each frame. `update()` no longer allocates or disposes objects per frame.
- **`PhysicsDebugRenderer`**: pooled `Map<collider.handle, Mesh>`; a single shared sensor/body material created lazily once; colliders that disappear are hidden, not recreated. No per-frame material/mesh churn.
- **`NightScene`**: road divider dashes and the conifer forest now render as **thin instances** over shared master geometry + material (a handful of draw calls instead of hundreds of individual meshes). Masters stay visible so instances are processed; their own copy is never drawn.
- **`DebugPanel`**: DOM shell built once; metric rows created lazily and their text cells reused, so per-frame updates mutate existing nodes instead of rebuilding `innerHTML`. Close listener attached once (fixes a per-frame listener leak).
- **`NightScene` street lamps**: point lights start disabled and are distance-culled per frame with hysteresis (turn on inside 85u, off beyond 110u), so the many lamp lights only cost what is near the car.
- **Bundle splitting** (`vite.config.ts`): `manualChunks` moves `@babylonjs` and `@dimforge` into dedicated `babylon`/`rapier` chunks; the application entry chunk drops from 3.69 MB to ~130 kB (37 kB gzip). Chunks are preloaded via `modulepreload`.
- **Tests**: `tests/unit/debug/DebugPanel.test.ts` (no DOM node recreation, single close listener, hidden panel skips work) + `tests/unit/rendering/NightSceneLampCulling.test.ts` (lamps start disabled, distance-driven on/off). 425 unit tests.

## 0.0.5 (2026-08-04) — Audio, HUD, and Subtitles (Phase 5)

### Added

- **Audio engine abstraction** (`src/audio/engine/`):
  - `GameAudioEngine`: backend contract for buses, loop/one-shot sounds, and the listener
  - `BabylonAudioEngineAdapter`: production implementation on Babylon `AudioEngineV2` (`CreateAudioEngineAsync`, named buses, loop/one-shot sounds, `unlockAsync` autoplay flow)
- **Buses and state**:
  - `AudioBusManager`: real bus graph (master, engine, vehicle, tires, road, collisions, environment, ui), per-bus volume/mute with effective-volume snapshots, and `setMasterMuted` so `M`/"Silenciar todo" mutes the whole mix without losing per-bus volumes
  - `AudioState`, `AudioConfig`, `AudioAssetLoader` (graceful failure → null), `AudioLifecycleController`, `AudioUnlockController`, `AudioSettingsController`
- **Vehicle audio** (`src/audio/vehicle/`):
  - `EngineAudioController`: five-layer cross-fade (idle/low/mid/high/load) + playback-rate RPM
  - `EngineAudioState`: estimated RPM/load derived from motion + input (documented as audio-shaping approximation, swappable for a real transmission)
  - `RoadNoiseController`, `WindAudioController`, `TireAudioController` (screech on slip), `CollisionAudioController` (impact one-shots on velocity drop)
  - `VehicleAudioController`: per-frame orchestration + telemetry
- **Environment audio** (`src/audio/environment/`):
  - `AmbientAudioController`: looping night ambience on the environment bus
  - `SpatialAudioSource`: spatial power-line hum positioned in the world
- **Listener synchronization** (`src/audio/AudioListenerSynchronizer.ts`): converts the camera rotation to the WebAudio listener quaternion via `R_camera · Yaw180`, so the listener forward (computed as `R · (0,0,−1)`) exactly matches the vehicle +Z forward. Verified: `applyQuaternion(R_listener, (0,0,−1)) === (0,0,1)`.
- **HUD** (`src/ui/hud/HudView.ts`): minimal speedometer overlay (speed, gear, handbrake/lights pills, audio mute button with `aria-pressed`, audio-locked indicator). Re-renders only when its serialized snapshot changes.
- **Subtitles** (`src/ui/subtitles/`): `SubtitleCue`/`selectActiveCue`, `SubtitleTrack` (demo track: engine at 2s, road at 10s, power-line at 18s), `SubtitleController`, `SubtitleView`.
- **Audio UI** (`src/ui/audio/`): `AudioUnlockScreen` (gesture-gated start), `AudioSettingsView` (bus volumes/mutes, master mute, subtitles), `AudioDebugMetrics` (F6 panel with live `veh.*` and `bus.*` metrics).
- **Controls**: `M` toggles master audio mute (dev), `F6` toggles audio debug + settings panels (dev).
- **Asset pipeline**: `tools/generate-audio/generate.mjs` procedurally emits 16-bit mono 22.05 kHz WAVs to `public/audio/`; `pnpm gen:audio` regenerates, `pnpm assets:validate` validates the 12 WAVs (exists, >1 KB, RIFF header).
- **Tests**: 110 new audio unit tests (412 total) across 16 suites with a `FakeAudioEngine`; 16 new Playwright E2E audio tests (34 E2E total). Playwright workers reduced to 2 for stable runs.

### Fixed

- `AudioBusManager.setMasterMuted`: master mute now actually reaches the gain graph (previously `toggleMasterMute` never muted the buses).
- `AudioDebugMetrics` and `AudioSettingsView` start `display:none` so F6 can toggle them from a hidden state.
- E2E robustness: metric polling holds the throttle during the poll, listens for the correct debug-row labels, and tolerates slow frame times under CI load.

## 0.0.4 (2026-08-02) — First-Person Driver Camera & Placeholder Cabin (Phase 4)

### Added

- **Camera system** (`src/camera/`):
  - `DriverCameraController`: first-person driver camera with pointer-lock head look, secondary motion, deterministic shake, and exponential smoothing
  - `ChaseCameraController`: external chase view with configurable offset and frame-rate-independent smoothing
  - `CameraManager`: centralises mode transitions (driver/chase/debug) and accessibility state
  - `CameraInputManager`: DOM pointer-lock lifecycle, mouse deltas, one-frame command pulses (C, V, F4, F5, M, N)
  - `HeadLookController`: pointer-driven head yaw/pitch with configurable limits, manual recenter (V key), and delayed auto-recenter
  - `CameraMotionController`: acceleration pitch, braking pitch, curve roll, vertical offset, longitudinal offset, dynamic FOV — all exponentially smoothed
  - `CameraShakeController`: deterministic 6-axis vibration (3 position + 3 rotation) driven by seeded sine frequencies, scaled by speed and suspension compression
  - `CameraTransformComposer`: quaternion composition pipeline (base → seat → look → motion → shake), allocation-free
  - `CameraMath`: frame-rate-independent exponential damping, safe quaternion math
- **Placeholder cabin** (`src/rendering/vehicle/`):
  - `CabinAnchorPoints`: 16 named anchor TransformNodes (driverCamera, steeringWheel, speedometer, tachometer, radio, digitalClock, mirrors, note, map, dogFigurine, gearLever, handbrake, passengerSeat, rearSeats)
  - `CabinMaterials`: charcoal/amber palette StandardMaterials (dashboard, upholstery, radio, metal, instruments, indicators, paper, mirror, hood paint)
  - `DashboardVisual`: placeholder cabin shell geometry
  - `VehicleCabinVisual`: per-mode visibility (driver shows cabin + hides chassis; chase shows chassis + hides cabin)
- **Steering wheel** (`src/rendering/vehicle/SteeringWheelVisual.ts`): three-spoke torus + hub + spokes, driven by processed vehicle steering angle with configurable ratio (15.5:1) and max lock (450°)
- **Instrument cluster** (`src/rendering/vehicle/InstrumentClusterVisual.ts`):
  - Speedometer gauge with 5 tick marks and amber needle (0–220 km/h)
  - Tachometer gauge with 5 tick marks and amber needle (0–7000 RPM, estimated)
  - Headlight (green), handbrake (red), direction (amber) indicator boxes
- **Estimated engine speed** (`src/rendering/vehicle/EstimatedEngineSpeedSource.ts`): placeholder RPM estimation for tachometer display
- **Accessibility controls**: M key toggles reduced motion (50% motion scale), N key toggles procedural vibration; both accessible via keyboard and future overlay buttons
- **Camera controls overlay** (`src/ui/CameraControlsOverlay.ts`): mode indicator, pointer-lock prompt, accessibility state display
- **Debug tools**: `CabinDebugRenderer` (F5) renders anchor gizmos, `CameraDebugMetrics` reports camera telemetry to debug panel
- **Configuration**: `cameraConfig.ts` (seat, fov, limits, smoothing, motion, chase, vibration tuning + validation), `cabinConfig.ts` (dimensions, palette, anchors, instruments + validation)
- **197 new unit tests** (300 total): camera system, head look, motion, shake, transform composer, input manager, cabin anchors, instrument math, steering math, vehicle presentation
- **E2E camera tests**: driver/chase mode switching, pointer lock lifecycle, reduced motion, vibration, debug mode, forward-vector (+z) telemetry, V recenter

### Changed

- **Camera orientation fix**: Babylon's default left-handed camera forward is **+z**, not −z. `DriverCameraController` previously applied a `YAW_PI` flip assuming otherwise, which pointed the driver camera backward into the cabin. The flip was removed and the +z forward convention is pinned by regression tests and exposed as `cameraForwardX/Y/Z` telemetry
- **Driver camera pitch tuned down**: `motion.pitchStrength` 0.035 → 0.012 and `maxPitchDeg` 4° → 2° so acceleration/braking pitch no longer reads as a head-jolt
- `GameApplication` simplified — removed chaseCam management, C key handling now lives in `CameraInputManager`
- `VehiclePresentation` orchestrates all presentation concerns (cabin, instruments, steering wheel, camera, overlay) so `GameApplication` only calls `update()` once per frame
- README controls section updated with driver/chase camera, recenter, accessibility, and dev-only keys
- Project structure updated to reflect `src/camera/` module

### Known Limitations

- No audio (Phase 5)
- No final cabin art — all geometry is placeholder (Blender replacement planned)
- No mirrors, no reflections
- No persistence (save/load)
- Tachometer uses estimated RPM, not a real engine speed source
- No final textures — placeholder materials only

## 0.0.3 (2026-08-01) — Physics & lighting tuning (Phase 3.1)

### Changed

- **Chassis**: mass 1200 → 1350 kg, COM lowered to y −0.42, angular damping 0.5 → 0.7, restitution 0.1 → 0.05 (heavier, more planted, less bouncing)
- **Suspension**: per-axle tuning — front firmer spring (60000) + compression damping (5200) for dive control; rear softer spring (52000) + strong rebound damping (6000) to stop the tail lifting; global damping up to calm oscillation
- **Braking**: total force 12000 → 8000 N with 65/35 front bias (`brakeBiasFront`), so the car stops hard without nose-diving or lifting the tail
- **Reverse**: engages only below `reverseEngageSpeed` (0.25 m/s) and after `reverseEngageDelay` (0.4 s) of holding the brake — a quick S tap never flips the car into reverse
- **Steering**: max lock 0.6 → 0.5 rad, high-speed lock 0.2 → 0.12 rad, reduction speed 22 m/s; dedicated (slower) steering response/return speed in input smoothing
- **Tyres**: lateral model now saturating `tanh` (progressive grip→slide transition), `lateralStiffness` 2.0 → 1.5, front/rear lateral grip 2.2/2.0 → 2.0/1.8, longitudinal grip 1.5 → 1.3, handbrake grip multiplier 0.35 → 0.45
- **Force limits**: `maxSuspensionForce` (8 kN/wheel) and `maxAngularSpeed` (5 rad/s) clamps added
- **Stability assists**: configurable yaw stabiliser (`yawDampingTorque`, `maxYawAssistTorque`) and speed-squared downforce (`downforceCoefficient`) — both mild and documented
- **Bug fix**: rolling resistance now only opposes actual rolling (ramps over 1 m/s); the car no longer creeps backward while stationary
- **Config validation**: `validateVehicleConfig()` enforces wheel layout, per-axle values and ranges; called in the controller constructor
- **Lighting**: ambient 0.08 → 0.16, moonlight 0.15 → 0.35, fog density 0.003 → 0.0022 with lighter colour, headlights follow the chassis (intensity 1.6, range 55, 30° cone), road/ground/poles/trees/divider materials brightened for readability
- **Telemetry**: added front/rear compression + load split, total drive/brake/lateral forces, pitch, roll, angular velocity, longitudinal acceleration, handbrake state, per-wheel `longitudinalForce`/`lateralForce`
- **Tests**: 20 new unit tests (config validation, per-axle tuning, brake bias, reverse delay, hard-braking rear-plant, no-bounce turn, fast corner, handbrake grip reduction, tyre tanh model, steering-specific smoothing) — 119 total

## 0.0.2 (2026-08-01)

### Added

- Phase 3: drivable raycast vehicle
  - `src/vehicle/`: WheelConfig (wheel anchors/sizing), WheelState + telemetry, WheelRaycastSystem (castWheelRay), SuspensionSystem (spring+damper force), SteeringSystem (speed-reduced steer angle), TireForceSystem (friction ellipse budget + lateral slip), VehicleController (replaces ChassisController: body, per-step `resetForces`/`resetTorques`, forces at contact points, aero drag, spawn rotation, captureAfterStep/applyInterpolation/reset/dispose)
  - `src/config/vehicleConfig.ts`: `defaultVehicleConfig` + `makeWheel` tuning table (springs, damping, grips, engine/brake/handbrake forces, speed limits, steering)
  - `src/vehicle/VehicleMath.ts`: added `dot`, `addVec`, `scaleVec`
  - `src/input/InputManager` + `InputSmoother`: response/return-speed smoothing for steering, throttle, brake
  - `src/rendering/vehicle/WheelVisualSynchronizer`: provisional per-wheel cylinders with steer yaw/tilt
  - `src/debug/WheelDebugRenderer`: contact-point debug spheres (F3)
  - Chase camera (C), reset (R), vehicle metrics in DebugPanel (speed, velY, wheels, steer, cam)
  - 52 new unit tests (VehicleController physics scenarios, subsystems, input smoothing), total 97
  - 2 Playwright E2E driving tests (accelerate, reset)
- Fixed Rapier force-accumulation quirk: forces persist across `world.step()`, resolved via `resetForces`/`resetTorques` each tick

### Changed

- `GameApplication` now drives vehicle + input + chase camera in the render loop

## 0.0.1 (2026-07-30)

### Added

- Initial project scaffold with Vite + TypeScript (strict mode)
- ESLint, Prettier, Vitest, Playwright configured
- GameConfig, GraphicsConfig, PhysicsConfig with strict defaults
- README, ROADMAP, CHANGELOG, architecture docs
- Phase 1: Babylon.js 9.18 3D scene with WebGPU/WebGL fallback, NightScene (ground, road, props, lighting, fog), DebugCameraController, GameApplication state machine, DisposableStore, DebugPanel, LoadingScreen, ErrorScreen, Playwright E2E
- Phase 2: Rapier 3D physics integration
  - PhysicsWorld wrapper around RAPIER.World
  - PhysicsStepController with fixed timestep + accumulator + interpolation alpha
  - ChassisController: dynamic rigid body + cuboid collider + visual mesh + PhysicsRenderSynchronizer
  - Ground and road physical colliders
  - Reset mechanic (R key)
  - Upside-down detection via quaternion math (threshold: -0.5 default)
  - PhysicsDebugRenderer (wireframe collider boxes, F2 toggle)
  - Visibility change handler (resets accumulator on tab hide)
  - Extended DebugPanel with physics telemetry (position, velocity, grounded, upsideDown, physics steps, accumulator, interpolation alpha)
  - Dependencies: `@dimforge/rapier3d-compat`
  - 18 new unit tests (PhysicsStepController: 9, ChassisState: 5, PhysicsConfig: 4)
  - Total: 45 tests passing
