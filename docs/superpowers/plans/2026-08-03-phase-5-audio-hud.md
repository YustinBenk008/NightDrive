# Phase 5 — Audio, HUD & Subtitles: Implementation Report

**Date:** 2026-08-04 · **Scope:** Phase 5 (audio system + minimal HUD overlay + subtitles)

## 1. Outcome

NightDrive now has a complete, autoplay-gated audio system built on Babylon's modern
`AudioEngineV2`, a minimal speedometer HUD, an optional subtitle track, and a small audio
settings/debug surface. The vehicle reads as alive: layered engine, road and wind noise,
tire screeches, collision impacts, and a quiet night ambience with a spatial power-line hum.

Gates at hand-off, all green:

| Gate              | Result                      |
| ----------------- | --------------------------- |
| `pnpm typecheck`  | ✓                           |
| `pnpm lint`       | ✓ (ESLint, strict TS)       |
| `pnpm format:fix` | ✓ (Prettier)                |
| `pnpm test`       | 412 unit tests / 52 files ✓ |
| `pnpm build`      | ✓ (~0.9 s)                  |
| `pnpm test:e2e`   | 34 E2E tests ✓ (2 workers)  |

## 2. Key decisions

1. **AudioEngineV2, not the legacy engine.** `CreateAudioEngineAsync` + named buses +
   `unlockAsync` replaces the old `BabylonAudioEngine` API (Babylon 9.18.2). All audio code
   above the adapter is plain TypeScript behind a `GameAudioEngine` contract and is tested
   with a `FakeAudioEngine`.
2. **Listener conversion is a Yaw-180 compose, not a camera flip.** WebAudio forward is
   `R · (0,0,−1)`; the scene forward is +Z. The adapter feeds the engine `R_camera · Yaw180`,
   which maps `(0,0,−1) → (0,0,1)` exactly. Verified live and unit-tested.
3. **Master mute must reach the gain graph.** The real bug found during Phase 5:
   `toggleMasterMute()` flipped a flag but never muted buses. `AudioBusManager.setMasterMuted`
   now silences every bus while remembering per-bus volumes.
4. **RPM is estimated from motion + input** (`EngineAudioState`), documented as an
   audio-shaping approximation, isolated so a real transmission can be swapped in later.
5. **Subtitles are a pure cue model** (`selectActiveCue`) driven by the audio update clock,
   so the whole subtitle layer is unit-testable and gated on the audio lifecycle.
6. **E2E stability under load.** Three flaky tests were hardened: throttle is held while
   metric polling runs, debug rows are read by their real labels, and `#audio-settings` /
   `#audio-debug` start hidden so F6 toggles deterministically. Playwright runs at 2 workers.

## 3. Delivered modules

- `src/audio/` — `AudioManager`, `AudioBusManager`, `AudioState`, `AudioConfig`,
  `AudioAssetLoader`, `AudioListenerSynchronizer`, `AudioSettingsController`,
  `AudioUnlockController`, `AudioLifecycleController`, `engine/GameAudioEngine`,
  `engine/BabylonAudioEngineAdapter`, `vehicle/*` (5 controllers + `EngineAudioState`),
  `environment/*` (ambience + spatial hum).
- `src/ui/hud/HudView.ts`, `src/ui/subtitles/*`, `src/ui/audio/*` (unlock, settings, debug).
- `tools/generate-audio/generate.mjs` → 12 procedural WAVs in `public/audio/`.
- `tests/unit/audio/*` (16 suites, 110 tests + `fakes.ts`), `tests/e2e/audio.spec.ts` (16 tests).

## 4. Controls

- `Comenzar` (click) — unlock audio (autoplay gesture).
- `M` — master audio mute (dev builds).
- `F6` — toggle audio debug + settings panels (dev builds).
- `R` — reset vehicle; rewinds the subtitle track.
- HUD `Audio` button — toggles master mute and mirrors state via `aria-pressed`.

## 5. Known limitations

- Engine RPM remains an estimate until a transmission/gearbox exists.
- Muting `M` is dev-only; production mute flows through the settings panel.
- Audio assets are procedurally generated placeholders, not field recordings.
- The demo subtitle track is static; narrative-driven cues are future work.

## 6. Next

Phase 6 (procedural road generator) is already specced and planned in
`docs/superpowers/specs/2026-08-03-procedural-road-generator-design.md` +
`docs/superpowers/plans/2026-08-03-procedural-road-generator-implementation.md`. After that:
gameplay loop (deliveries/timer, scoring, game-over, saves).
