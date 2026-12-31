# NightDrive — Development Roadmap

## Completed

- Phase 0: Project setup, TypeScript strict, ESLint, Prettier, Vitest
- Phase 1: Babylon.js 3D scene, WebGPU/WebGL fallback, night scene, debug camera, debug panel, loading/error screens, Playwright E2E
- Phase 2: Rapier 3D physics, fixed timestep, ground/road colliders, chassis rigid body, gravity, collision detection, visual sync with interpolation, reset mechanical, upside-down detection, physics debug renderer (wireframe colliders), visibility change handling, extended debug telemetry (physics steps, accumulator, chassis position, velocity, grounded/upsideDown state)
- Phase 3: Vehicle controller — raycast wheels with suspension, tire model (friction ellipse + lateral slip), engine force, steering with speed reduction, brakes/reverse, handbrake, smoothed input, chase camera, wheel visuals + contact debug (F3), extended telemetry (speed, wheels, steer), 52 new unit tests (97 total) and driving E2E tests
- Phase 4: First-person driver camera (pointer-lock head look, secondary motion, deterministic vibration, mode transitions), placeholder late-1980s cabin (16 named anchors, charcoal/amber palette), steering wheel, speedometer, estimated tachometer, indicators, accessibility controls (reduced motion, vibration toggle), camera controls overlay, 300 total unit tests, E2E camera tests. Camera orientation convention validated: world-space forward is +z (no 180° flip).
- Phase 5: Audio, HUD, and subtitles — Babylon AudioEngineV2 adapter behind a `GameAudioEngine` contract, layered engine audio (idle/low/mid/high/load cross-fade + playback-rate RPM), road/wind/tire/collision sounds, night ambience + spatial power-line hum, WebAudio listener synchronized to the +Z driver forward, autoplay unlock screen, master mute + F6 debug/settings panels, minimal HUD overlay, demo subtitle track, procedural WAV generator, 412 total unit tests and 34 E2E tests.
- Phase 6: Procedural road generator — deterministic Mulberry32 frontier generator (`straight`, cubic Bézier `curve`, and T-`junction` segments), Babylon.js box/ribbon/thin-instanced divider builder, Rapier cuboid/trimesh colliders, ref-counted 50m tile streaming (`renderRadius: 200m`, `physicsRadius: 300m`, bounded per-frame load/unload), dynamic ground recentering, and procedural roadside lamps/trees.
- Phase 7: Gameplay loop — deterministic roadside delivery waypoints (`DeliveryPlanner`), pure state machine (`GameplayController`: `ready` / `active` / `gameover`) with countdown timer, distance + delivery + time-bonus scoring, rollover grace window, lightweight 3D amber beacon (`DeliveryBeaconVisual`), top-center gameplay HUD (`GameplayHudView`), full-screen game-over summary (`GameOverScreen`), and versioned `localStorage` persistence (`SaveSystem`).

## In Progress

None.

## Next

- Phase 8: Narrative engine & atmospheric horror events — synchronized radio/recording story tracks, road-triggered environmental anomalies, and final art/audio integration

## Blocked

None.

## Discarded

None.
