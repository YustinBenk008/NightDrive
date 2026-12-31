# NightDrive

A single-player 3D browser game blending nighttime driving, psychological horror, and environmental storytelling.

## Vision

The player drives alone along dark roads while listening to horror stories, radio conversations, recordings, or paranormal accounts. The stories synchronize with visual and audio events in the environment.

## Tech Stack

- **Language**: TypeScript (strict mode)
- **Bundler**: Vite 8
- **3D Engine**: Babylon.js 9.18
- **Physics**: Rapier 3D (Phase 2+)
- **Testing**: Vitest (unit/integration), Playwright (E2E)
- **Package Manager**: pnpm

## Prerequisites

- Node.js >= 20
- pnpm >= 9

## Setup

```bash
pnpm install
```

## Commands

| Command              | Description                      |
| -------------------- | -------------------------------- |
| `pnpm dev`           | Start dev server with hot reload |
| `pnpm build`         | Type-check and bundle for prod   |
| `pnpm preview`       | Preview production build         |
| `pnpm typecheck`     | Run TypeScript type checking     |
| `pnpm lint`          | Run ESLint                       |
| `pnpm lint:fix`      | Auto-fix lint issues             |
| `pnpm format`        | Check formatting with Prettier   |
| `pnpm format:fix`    | Auto-fix formatting              |
| `pnpm test`          | Run Vitest tests                 |
| `pnpm test:watch`    | Run tests in watch mode          |
| `pnpm test:coverage` | Run tests with coverage report   |
| `pnpm test:e2e`      | Run Playwright E2E tests         |

## Controls

| Key    | Action                                      |
| ------ | ------------------------------------------- |
| W      | Throttle                                    |
| S      | Brake / reverse (stopped)                   |
| A / D  | Steer                                       |
| Space  | Handbrake                                   |
| C      | Toggle driver / chase camera                |
| V      | Recenter view (driver mode)                 |
| R      | Reset vehicle                               |
| B      | Toggle reduced motion (accessibility)       |
| N      | Toggle procedural vibration (accessibility) |
| M      | Toggle master audio mute                    |
| F1     | Toggle debug panel                          |
| F2     | Toggle physics wireframe                    |
| F3     | Toggle wheel contact debug                  |
| F4     | Toggle debug camera _[dev only]_            |
| F5     | Toggle cabin anchor debug _[dev only]_      |
| F6     | Toggle audio debug & settings _[dev only]_  |
| Escape | Release pointer lock                        |

**Pointer lock**: In driver mode, click the canvas to capture the mouse and look
around. Moving the mouse rotates the head view; Escape releases the lock. The
driver camera is the **default mode** when the game starts.

## WebGPU / WebGL Support

NightDrive attempts to use WebGPU when available. If WebGPU fails, it automatically falls back to WebGL. The selected engine is displayed during loading and in the debug panel.

## Project Structure

```
src/
├── app/          # Application core (state machine, GameApplication, VehiclePresentation)
├── audio/        # Audio engine adapter, buses, vehicle/environment audio, listener sync
├── camera/       # Driver camera, head look, motion, shake, input, manager
├── config/       # Game configuration and tuning (audio, camera, road, gameplay, hud)
├── debug/        # Dev-only debug panels and tools
├── gameplay/     # Phase 7 gameplay loop (DeliveryPlanner, GameplayController, DeliveryBeaconVisual)
├── input/        # Smoothed input (InputManager, InputSmoother)
├── narrative/    # Narrative engine (future)
├── persistence/  # Versioned localStorage SaveSystem (records & lifetime stats)
├── physics/      # Rapier physics (fixed timestep)
├── rendering/    # Babylon.js rendering layer
│   ├── engine/   # Engine factory (WebGPU/WebGL)
│   ├── scene/    # NightScene
│   ├── camera/   # DebugCameraController
│   ├── vehicle/  # Cabin visuals, instruments, steering wheel
│   └── lifecycle/# DisposableStore
├── road/         # Procedural Bézier road generator, mesh/physics builders, tile streaming
└── ui/           # LoadingScreen, ErrorScreen, CameraControlsOverlay, HUD, gameplay HUD,
                  # game-over screen, audio UI, subtitles, styles
```

## Status

**Phase 7 — Gameplay Loop** _(complete)_

- [x] Deterministic roadside delivery planner (`DeliveryPlanner`) over the streamed road network
- [x] Pure `GameplayController` state machine (`ready` → `active` → `gameover`) with countdown timer, distance/delivery/time-bonus scoring, and rollover grace window
- [x] Lightweight 3D emissive delivery beacon (`DeliveryBeaconVisual`) with pulsing ground ring
- [x] Top-center `GameplayHudView` (timer, score, distance, deliveries, compass bearing arrow, rollover warning) and `GameOverScreen` overlay with `NUEVO RÉCORD` badge and restart action
- [x] Versioned `localStorage` `SaveSystem` (`nightdrive:save:v1`) storing best score/distance/deliveries and lifetime totals with corruption resilience

**Phase 6 — Procedural Road Generator & Tile Streaming** _(complete)_

- [x] Deterministic Mulberry32 road generator (`straight`, C1 cubic Bézier `curve`, T-`junction` branches)
- [x] Pure Bézier math (`sampleBezier`, tangents, arc length, XZ normals, road occupancy)
- [x] Babylon.js `RoadMeshBuilder` (box straights, 32-sample ribbons, thin-instanced centerline dividers)
- [x] Rapier `RoadPhysicsMaker` (cuboid straights, 24-sample upward-facing trimesh curves, dynamic ground collider)
- [x] Tile-based `RoadStreamingManager` (50m tiles, 200m render / 300m physics radii, ref-counted segments, per-frame load/unload budgets)
- [x] Dynamic ground recentering + procedural roadside street lamps and thin-instanced trees

**Phase 5 — Audio, HUD, and Subtitles** _(complete)_

- [x] Babylon AudioEngineV2 adapter (buses, loops, one-shots, listener) behind a `GameAudioEngine` contract
- [x] Layered engine audio (idle/low/mid/high/load cross-fade + playback-rate RPM)
- [x] Road noise and wind (speed-driven), tire screech and collision one-shots
- [x] Night ambience loop + spatial power-line hum with synchronized WebAudio listener (+Z forward)
- [x] Autoplay-gesture unlock screen, master mute (`M`), F6 audio debug/settings panels
- [x] Minimal HUD overlay (speed, gear, status pills, audio mute/locked)
- [x] Subtitles (demo track) with a settings toggle
- [x] Procedural 16-bit mono 22.05 kHz WAV generator + asset validation (`pnpm gen:audio`, `pnpm assets:validate`)
- [x] Listener conversion validated: camera +Z forward maps to WebAudio forward exactly

**Phase 4 — First-Person Driver Camera & Placeholder Cabin** _(complete)_

- [x] First-person driver camera with pointer-lock head look
- [x] Chase camera (C toggle) with configurable local offset
- [x] Debug free camera (F4, dev only)
- [x] Secondary motion (acceleration pitch, braking pitch, curve roll, vertical)
- [x] Deterministic camera vibration (seeded sine per axis)
- [x] Placeholder late-1980s cabin (charcoal/amber palette, no textures)
- [x] 16 named cabin anchors for future props
- [x] Working steering wheel (processed steering angle)
- [x] Speedometer, estimated tachometer, status indicators
- [x] Accessibility controls (B: reduced motion, N: vibration toggle; persisted in `localStorage`)
- [x] Camera controls overlay (V recenter, mode indicator)
- [x] Camera orientation convention fixed: world forward is +z, no 180° flip

**Phase 3 — Drivable Vehicle** _(complete)_

- [x] Raycast wheel suspension (spring + damper)
- [x] Tire model with friction ellipse + lateral slip
- [x] Engine force with high-speed torque taper, Ackermann steering, brakes, reverse, handbrake
- [x] Smoothed input (response/return speeds)
- [x] Chase camera (C toggle)
- [x] Wheel visuals + contact-point debug (F3)
- [x] Reset (R) and upside-down recovery
- [x] Telemetry in debug panel (speed, wheels, steer, grip utilization)

**Phase 2 — Rapier and Chassis** _(complete)_

- [x] Rapier 3D, fixed timestep, ground/road colliders, gravity
- [x] Chassis rigid body with interpolation, reset, upside-down detection
- [x] Physics debug wireframe (F2) and extended telemetry

**Phase 1 — 3D Scene** _(complete)_

- [x] Babylon.js engine with WebGPU/WebGL fallback
- [x] Night scene with ground, road, props, lighting, fog
- [x] Debug free camera
- [x] Loading and error screens
- [x] Debug panel (F1 toggle)
- [x] Continuous integration workflow

## Next

- **Phase 8 — Narrative Engine & Horror Events**: _Synchronized radio/recording stories, road-triggered atmospheric anomalies, final art & audio integration_

## Known Issues

- WebGPU not tested on real hardware (only WebGL in CI/headless)
- Playwright E2E may require `--no-sandbox` in certain CI environments
- Provisional wheel visuals (cylinders); full meshes pending
- Placeholder cabin geometry — all meshes will be replaced by Blender art
- Procedural placeholder audio (WAV), no mirrors, no final textures
- Tachometer is estimated (no real engine RPM source yet)
