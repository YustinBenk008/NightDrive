# Phase 4 Driver Camera and Placeholder Cabin Design

## Goal

Deliver NightDrive's first-person driving experience with a comfortable,
layered driver camera and a modular placeholder cabin. Preserve the Phase 3.1
vehicle simulation and keep audio, narrative, interactions, final art, and
expensive mirrors outside this phase.

## Initial State

- The only Babylon camera is `DebugCameraController`'s `UniversalCamera`.
- Chase behavior is embedded in `GameApplication` and writes directly to that
  debug camera from captured physics state.
- The chassis mesh is interpolated by `PhysicsRenderSynchronizer`; wheel
  visuals use captured vehicle state rather than a shared visual root.
- There is no camera input model, pointer-lock lifecycle, cabin hierarchy, or
  camera-specific telemetry.
- Phase 3.1 physics and lighting are integrated. Typecheck, lint, 120 unit
  tests, build, and 3 E2E tests pass. The global formatting check has two
  existing failures: `docs/physics/vehicle-controller.md` and generated
  `test-results/.last-run.json`.

## Architecture

### Vehicle visual root

Introduce a `VehicleVisualRoot` transform node driven by the existing physics
interpolator. Parent the placeholder chassis exterior and cabin to this root.
Wheel visuals continue to compute suspension positions from wheel telemetry,
but use the interpolated root transform as their chassis source.

The visual root is the only camera-facing vehicle transform. Camera code must
not access a Rapier rigid body. In driver mode, the placeholder exterior body
and wheel cylinders are hidden while the cabin, hood, road, and environment
remain visible. Chase and debug modes restore exterior visibility.

### Vehicle motion state

Expose a read-only `VehicleMotionState` from `VehicleController` containing:

- forward and lateral speed in meters per second;
- scalar speed in meters per second and kilometers per hour;
- longitudinal acceleration;
- processed steering angle;
- average suspension compression;
- grounded wheel count;
- handbrake state;
- direction state: `forward`, `reverse`, or `neutral`.

The state is calculated once by the vehicle system and shared by the camera,
instrument cluster, steering wheel, and debug telemetry. Consumers must not
duplicate velocity conversion or inspect Rapier internals.

### Camera modules

Create focused modules under `src/camera/`:

- `CameraMode`: `driver | chase | debug`.
- `CameraManager`: owns mode transitions and selects Babylon's active camera.
- `CameraInputManager`: owns pointer lock, mouse deltas, focus clearing, and
  camera command pulses independently from vehicle input.
- `HeadLookController`: tracks target/current yaw and pitch, clamps limits,
  detects active looking, and performs manual or delayed automatic recentering.
- `CameraMotionController`: filters acceleration pitch/offset, braking
  pitch/offset, curve roll, vertical lag, and optional dynamic FOV.
- `CameraShakeController`: generates deterministic, band-limited vibration
  from elapsed time, speed, grounded wheels, and suspension compression.
- `CameraTransformComposer`: composes base visual transform, seat anchor,
  head look, secondary motion, and vibration in that exact order.
- `DriverCameraController`: smooths the visual-root base transform and applies
  the composed result to the game camera.
- `ChaseCameraController`: preserves the existing external inspection view,
  but uses frame-rate-independent smoothing and the interpolated visual root.
- `CameraMath`: allocation-free scalar/vector/quaternion helpers and stable
  exponential damping functions.

Use one game `UniversalCamera` for driver and chase modes, with Babylon camera
inputs cleared. Keep the existing debug camera as a separate development-only
camera whose mouse and keyboard inputs are attached only while debug mode is
active.

## Transform Composition

The driver-camera transform is composed as:

```text
Interpolated VehicleVisualRoot
└── configurable local DriverSeatAnchor
    └── filtered base position and rotation
        └── head yaw and pitch
            └── acceleration/braking/curve/vertical motion
                └── procedural vibration
                    └── reserved future-effect layer
```

Yaw and pitch remain separate controller values. Mouse input never introduces
roll. Quaternion multiplication happens only in the composer, and the final
quaternion is normalized. Base position, base rotation, look, motion channels,
shake, and FOV each use independent time-based smoothing.

## Configuration

`src/config/cameraConfig.ts` is the single source for:

- seat position and rotation;
- FOV and optional speed-based FOV delta;
- left/right yaw and up/down pitch limits;
- pointer sensitivity;
- manual and automatic recenter speeds and delay;
- base position and rotation smoothing;
- acceleration, braking, corner-roll, vertical-lag, and vibration parameters;
- chase offset and smoothing;
- `minZ` and `maxZ`.

Initial look limits are 110 degrees left/right, 50 degrees up, and 42 degrees
down. Driver `minZ` starts at 0.08 meters and is validated visually for cabin
clipping.

`CameraAccessibilityConfig` contains `reducedMotion`, `motionIntensity`,
`vibrationEnabled`, and `dynamicFovEnabled`. Reduced motion keeps base tracking
and head look while scaling secondary offsets, tilts, shake, and dynamic FOV
to a low comfort preset.

`src/config/cabinConfig.ts` owns dimensions, local anchor positions, steering
ratio/limit/smoothing, speedometer range, provisional tachometer range, and
the dark charcoal/amber material palette.

## Input and Pointer Lock

Camera and vehicle input remain separate. `CameraInputState` contains look
deltas and one-frame command pulses for recenter, mode switching, debug mode,
anchor debug, reduced motion, and vibration.

- Canvas click requests pointer lock through a user gesture.
- `pointerlockchange` controls the look-active state and prompt visibility.
- `pointerlockerror` restores the prompt and records an error state.
- Escape is handled by the browser and does not synthesize look movement.
- Blur, visibility loss, mode transition, and disposal clear accumulated mouse
  deltas and held camera state.
- Reacquiring lock preserves current yaw/pitch and starts with zero deltas.
- Vehicle keyboard input remains active while the player looks around.

Controls:

- `C`: toggle driver/chase.
- `F4`: toggle debug/previous game mode in development.
- `V`: smooth manual recenter.
- `F5`: cabin anchor debug in development.
- `M`: toggle reduced motion.
- `N`: toggle procedural vibration.

The HTML overlay says “Haz clic para mirar alrededor” whenever driver mode is
active without pointer lock. It also exposes reduced-motion and vibration
states so they can be tested without editing code. DOM updates occur only on
state changes.

## Secondary Motion and Comfort

Acceleration adds a small backward pitch and displacement. Braking adds a
small forward pitch and displacement. Lateral velocity and processed steering
produce a limited curve roll. Suspension compression contributes only to a
filtered vertical channel and shake intensity; raw wheel/chassis motion is not
copied into camera offsets.

All channels are clamped independently. Default maximums remain intentionally
small: approximately 1.5 degrees acceleration pitch, 2 degrees braking pitch,
2 degrees curve roll, and a few centimeters of displacement. Reduced motion
scales these down substantially and disables dynamic FOV amplification.

Shake uses continuous sine components with fixed frequencies and phases. It
does not call random functions per frame and does not allocate vectors or
quaternions during update.

Dynamic FOV is optional, enabled by default at a maximum increase of about 2
degrees at high road speed. It is smoothed, configurable, and disabled by
reduced motion.

## Placeholder Cabin

Create a late-1980s/early-1990s sedan cabin from simple Babylon geometry under
`src/rendering/vehicle/`:

- `VehicleCabinVisual`: owns `CabinRoot`, shell pieces, materials, visibility,
  anchor registry, and disposal.
- `DashboardVisual`: dashboard, center console, provisional radio, clock, and
  softly emissive trim.
- `SteeringWheelVisual`: three-spoke wheel driven by processed steering angle,
  configurable ratio, clamp, and frame-rate-independent return smoothing.
- `InstrumentClusterVisual`: working analog speedometer, encapsulated estimated
  tachometer, light/handbrake/direction indicators, and amber emission.
- `CabinAnchorPoints`: typed anchor names and local positions.
- `CabinDebugRenderer`: development-only anchor markers, local axes, bounds,
  and labels toggled with F5.

The cabin includes dashboard, steering wheel, instrument binnacle, center
console, radio face, windshield frame, A-pillars, partial roof, visible hood,
simple driver seat, dark provisional rear-view mirror, photograph/note, map,
and dog figurine. Geometry validates scale and composition only; no external
textures or final Blender art are introduced.

Explicit transform-node anchors exist for driver camera, steering wheel,
speedometer, tachometer, radio, digital clock, center/left/right mirrors, note,
map, dog figurine, gear lever, handbrake, passenger seat, and rear seats.

Materials are shared. The palette is charcoal and faded gray with amber
instrument emission, small green light accents, red brake indication, muted
upholstery, and restrained metallic highlights. Interior readability relies
mainly on emissive materials plus at most one very weak interior light.

The rear-view mirror is an opaque dark gradient/reflective placeholder with no
active mirror camera or render-to-texture.

## Instruments

The speedometer consumes `VehicleMotionState.speedKilometersPerHour`, maps it
to a clamped needle angle, and does not recalculate speed.

The tachometer consumes an `EstimatedEngineSpeedSource` interface. Phase 4's
implementation derives a clearly named estimated value from speed, throttle,
and direction; it is not presented as physical engine RPM and can be replaced
by a future powertrain/audio source.

Indicators show headlight-on state, handbrake state, and forward/reverse/
neutral direction. The steering wheel consumes processed steering angle from
vehicle motion state, never raw keyboard input.

## Update Order

Each rendered frame follows this order:

1. poll vehicle and camera input;
2. execute fixed vehicle simulation;
3. capture vehicle and wheel state;
4. interpolate `VehicleVisualRoot`;
5. update wheel visuals;
6. update cabin visibility and steering wheel;
7. update instruments;
8. update the active camera from interpolated visual transform;
9. refresh debug geometry and rate-limited telemetry;
10. render the scene.

Reset clears vehicle input, physics accumulation, head-motion filters, shake
phase offsets, and camera base smoothing without changing the selected camera
mode.

## Telemetry and Debugging

Extend rate-limited debug metrics with camera mode, pointer lock, current and
target yaw/pitch, seat position, acceleration/braking pitch, curve roll,
vibration magnitude, FOV, accessibility flags, smoothing, and near/far clip.

F5 toggles cabin anchor markers, labels, local axes, simple cabin bounds,
driver eye point, steering-wheel point, and dashboard points. This functionality
is created only in development/debug builds and is not permanently visible.

## Testing

Pure Vitest suites cover:

- yaw/pitch limits, invalid input sanitization, and clamps;
- manual/automatic recentering from positive and negative angles;
- exponential smoothing at zero, small, and large deltas, convergence,
  frame-rate equivalence, and no overshoot;
- acceleration, braking, corner, intensity-zero, reduced-motion, and clamps;
- deterministic shake bounds and disabled state;
- transform composition order and normalized quaternion output;
- steering-wheel ratio, limit, return, and processed-angle use;
- speed conversion/mapping at zero, midpoint, maximum, and overflow;
- estimated tachometer bounds and replaceable source contract;
- camera mode transitions and command pulses where DOM-independent seams exist.

Unit tests do not initialize WebGL.

Playwright validates running state, driver default, visible cabin, driver/chase
round-trip, debug mode in development, mouse-look telemetry where pointer lock
is granted, yaw/pitch limits, smooth recenter behavior, speedometer response,
steering-wheel response, reset stability, and absence of page errors.

Pointer lock is recorded as an actual E2E pass only when headless Chromium
grants it. If the environment refuses it, the limitation is reported and the
head-look controller remains covered through unit tests and exposed telemetry.

## Manual Validation

Use the running local build to inspect driver, chase, and debug modes. Record
road visibility, clipping, dashboard readability, steering-wheel placement,
look range, recentering, acceleration/braking/curve response, shake intensity,
reduced-motion difference, reset stability, and cabin anchor layout.

Automated visual inspection can verify geometry, orientation, clipping, and
state changes. Subjective comfort and motion-sickness acceptance require a
human playtest and must be reported as such rather than inferred.

## Documentation and Delivery

Update README controls/status, ROADMAP phases, CHANGELOG, camera architecture,
and placeholder-cabin art notes. Run the mandatory install, formatting,
typecheck, lint, unit, build, E2E, and manual browser validation commands.
Record all warnings and real limitations.

Stop after Phase 4. Do not implement audio, narrative, interactions, final
assets, persistent settings, expensive mirrors, or later gameplay systems.
