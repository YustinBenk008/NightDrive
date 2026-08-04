# Audio System Architecture

The Phase 5 audio system turns the deterministic vehicle physics into a living night-time
soundscape: a layered engine, road and wind noise, tire screeches, collision impacts, a quiet
night ambience with a distant power-line hum, spatial audio for environment sources, a
synchronized listener, optional subtitles, and an in-game audio settings panel.

## Runtime lifecycle

1. **Boot.** `GameApplication` builds `AudioManager` with containers for the unlock screen,
   subtitles, settings, and debug metrics. Until the user grants an audio gesture the engine
   stays suspended: the unlock screen is shown, no buses are resumed.
2. **Unlock.** `AudioUnlockController` listens for a click on the "Comenzar" button, calls
   `engine.unlockAsync()`, verifies the state is no longer `suspended`, and only then starts
   the managers (settings applied, vehicles created). If the browser denies the attempt the
   game keeps running without sound.
3. **Per-frame update.** `GameApplication` feeds `AudioFrameTelemetry` (vehicle motion, wheel
   states, input, linear velocity, delta time, elapsed time) into `AudioManager.update(...)`,
   which drives the engine/road/wind/tire/collision controllers, the ambience, the
   listener synchronizer, and the subtitle track.
4. **Reset / dispose.** On `R` (vehicle reset) `AudioManager.reset()` re-senses the vehicle
   and restarts the subtitle track. `AudioManager.dispose()` tears down buses and the engine.

## Module map

```
src/audio/
├── AudioManager.ts              Facade: wires controllers, owns update/reset/dispose/input
├── AudioState.ts                Shared audio runtime state + snapshot types
├── AudioConfig.ts               Runtime audio configuration (volumes, frequencies, flags)
├── AudioBusManager.ts           Real bus graph (master, engine, vehicle, tires, road,
│                                collisions, environment, ui) + master-mute + snapshots
├── AudioSettingsController.ts   Settings state (bus volumes, mute, master mute, subtitles)
├── AudioUnlockController.ts     Autoplay-gesture unlock flow
├── AudioLifecycleController.ts  Suspended → running transition + engine resume
├── AudioAssetLoader.ts          Loads loop/one-shot sounds, degrades failures to null
├── AudioListenerSynchronizer.ts Camera rotation → WebAudio listener quaternion
├── engine/
│   ├── GameAudioEngine.ts               Backend abstraction (bus/sound/listener contract)
│   └── BabylonAudioEngineAdapter.ts     Babylon AudioEngineV2 implementation
├── vehicle/                     Engine, road, wind, tire, collision controllers + RPM state
└── environment/                 Ambient night loop + spatial power-line hum
```

## Babylon integration (`engine/`)

`GameAudioEngine` is the contract the rest of the codebase programs against. The production
implementation, `BabylonAudioEngineAdapter`, is built on the modern **AudioEngineV2** API
(`@babylonjs/core/AudioV2`, Babylon 9.18.2):

- `CreateAudioEngineAsync` + `setLocked`/`unlockAsync` for the autoplay gesture flow.
- Named buses via `engine.createBusAsync(id, opts)`. A real `master` bus sits at the root of
  the graph; every other bus connects under it.
- Loop sounds with `createLoopSoundAsync` and one-shot sounds with `createOneShotSoundAsync`;
  one-shots apply volume and playback rate before `play()`.
- The adapter translates `AudioRuntimeState` between the engine enum and the game's own
  `AudioState` enum so the rest of the code never sees the Babylon types.

This adapter is the single touch-point with Babylon audio. Everything above it is plain,
testable TypeScript with a fake engine.

## Buses and master mute

`AudioBusManager` owns the eight real buses. Each bus keeps a base volume and a muted flag;
the **effective volume** is `muted ? 0 : volume`. `setMasterMuted(muted)` silences every bus
while preserving their individual volumes, so `M` (dev) and the settings "Silenciar todo"
checkbox mute the whole scene without losing the mix. `snapshot()` is the single source the
debug panel and settings view render from.

## Listener conversion (important detail)

The scene uses a left-handed coordinate convention where the vehicle's forward is **+Z**, but
WebAudio's `AudioListener` computes forward as `R · (0, 0, −1)`. `AudioListenerSynchronizer`
therefore converts the camera rotation with a 180° yaw about Y:

```
R_listener = R_camera · Yaw180      (Yaw180 = {x:0, y:1, z:0, w:0})
```

Applying `R_listener` to `(0,0,−1)` produces exactly `(0,0,1)`: the listener's perceived
forward matches the vehicle's +Z forward. This is the left-handed → right-handed WebAudio
conversion, **not** a camera flip. Verified live: `applyQuaternion(Yaw180·R, (0,0,−1)) === (0,0,1)`.

## Input and debugging

- `M` (dev builds): toggles master audio mute.
- `F6` (dev builds): toggles the audio debug + settings panels.
- The `#audio-debug` panel shows live `veh.rpm`, `veh.load`, `veh.road`, `veh.wind`,
  `veh.tire`, `bus.master`, `bus.engine`, `forward.z`, `unlocked`, and `state`.
- The `#audio-settings` panel adjusts per-bus volume (`engine`, `vehicle`, `environment`,
  `ui`), per-bus mute, subtitles, and master mute.

Both panels start `display:none` and are toggled from the same F6 pulse. The unlock screen
uses the `#audio-unlock` container, subtitles use `#subtitles`, and the HUD's audio status
lives in `#hud`.

## Testing strategy

- **Unit.** The controllers test against `AudioAssetLoader` + a `FakeAudioEngine` that
  emulates the real engine's contract (loop/one-shot creation rejects on configured ids, so
  loader failure → null degradation is covered). `FakeAudioBus` records volume calls;
  `FakeLoopSound`/`FakeOneShotSound` track play/dispose state. 110 audio tests across 16 suites.
- **E2E.** `tests/e2e/audio.spec.ts` drives the real app (16 tests): unlock flow, F6/M
  toggles, HUD indicators, listener +Z, RPM/road/wind behaviour, engine-bus volume, subtitles,
  the settings panel, and a page-error sweep. Run with 2 Playwright workers to stay stable on
  constrained hardware.
