# Vehicle Audio

The vehicle audio layer turns motion state into a layered, believable engine sound and
matches road, wind, tire, and collision sounds to what the car is actually doing.

## Engine layers

`src/audio/vehicle/EngineAudioController.ts` cross-fades between five loop layers produced by
`tools/generate-audio/generate.mjs`:

| Layer  | Role                                            |
| ------ | ----------------------------------------------- |
| `idle` | Baseline tick-over at rest.                     |
| `low`  | Low RPM rumble while cruising.                  |
| `mid`  | Mid-range presence when accelerating.           |
| `high` | High RPM screamer under full throttle.          |
| `load` | Intensifies with engine load regardless of RPM. |

Gains are computed per frame from `EngineAudioState` (see below) and normalized so the summed
layer gain never exceeds 1. Each layer volume is ramped with a short linear fade to avoid
clicks. RPM is applied via `sound.playbackRate` (normalized by an idle RPM offset) so the
sound both shifts pitch and changes character as the revs rise.

### `EngineAudioState` (estimated RPM)

There is no transmission or real RPM source yet. `EngineAudioState` derives a plausible RPM
purely from motion + input:

- `estimatedRpm` clamps a speed-based estimate into `[idleRpm, maxRpm]`.
- `normalizedRpm = estimatedRpm / maxRpm`.
- `load` combines throttle with longitudinal acceleration.
- `moving`, `reversing`, `throttle` round out the picture.

The estimate is explicitly documented as an **audio-shaping approximation**, isolated in
`EngineAudioState.ts` so a real transmission RPM can be swapped in later without touching the
controller.

## Road, wind, and tires

- `RoadNoiseController` — a speed-driven loop. Volume is 0 at rest and rises with forward
  speed (squared-ish curve), so it reads as "tyre noise on asphalt".
- `WindAudioController` — wind appears only once the car is moving fast enough
  (`speedThreshold` in `audioConfig`); below that it stays silent to keep the cabin quiet.
- `TireAudioController` — plays a `tire-screech` one-shot when longitudinal slip or lateral
  slip exceeds the threshold (acceleration chirp / cornering scrub). Volume tracks slip
  intensity; re-fires only after the previous screech has faded enough to avoid stuttering.

## Collisions

`CollisionAudioController` watches the vehicle's instantaneous velocity drop between physics
steps. When the delta exceeds `impactThreshold` a `collision-1`/`collision-2` one-shot plays
on the collisions bus at a volume proportional to the impact intensity (clamped). An
`impactCount` telemetry value lets the debug panel and tests observe impact activity.

## Orchestration

`VehicleAudioController.update(frame)` composes all of the above into one `VehicleAudioFrame`
(engine snapshot, road/wind/tire volumes, tire slip, impact intensity/count) and returns it to
`AudioManager`. Buses keep the mix tidy:

- `engine` — engine layers.
- `tires` — screeches.
- `road` — road loop.
- `collisions` — impacts.
- `vehicle` — a general catch-all for vehicle sounds.

Every controller is a pure class over `AudioAssetLoader` + bus handles, so unit tests drive
them with the `FakeAudioEngine` and assert on bus volume calls, playback-rate changes, and
one-shot play counts.
