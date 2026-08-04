# Application Architecture

## Module Responsibilities

### `src/app/`

- `GameApplication`: Orchestrates engine creation, scene loading, render loop, resize, and state management; drives physics loop and hands off to `VehiclePresentation` for rendering.
- `ApplicationState`: State machine (booting, loading, running, error, disposed) with transition validation.
- `VehiclePresentation`: Owns the first-person driver presentation — cabin visuals, instruments, steering wheel, camera system, and debug overlays. Accepts injectable dependencies for testability.
- `VehicleRenderUpdater`: Updates headlight transforms each frame after physics.

### `src/camera/`

- `CameraManager`: Centralises camera mode transitions (driver/chase/debug) and accessibility state (reduced motion, vibration). Forwards input to the active controller each frame.
- `DriverCameraController`: First-person driver camera. Owns the shared `UniversalCamera`, positions/orients it entirely by code each frame (no Babylon inputs). Composes base transform → seat anchor → head look → secondary motion → shake → final world transform.
- `ChaseCameraController`: External chase view with configurable local offset and frame-rate-independent smoothing. Shares the `UniversalCamera` with the driver controller.
- `HeadLookController`: Pure head-look controller. Consumes pointer deltas, applies configurable yaw/pitch limits, manual recenter (V key), and delayed auto-recenter.
- `CameraMotionController`: Secondary-motion channels — acceleration pitch, braking pitch, curve roll, vertical offset, longitudinal offset, dynamic FOV. All independently smoothed and scaled by accessibility settings.
- `CameraShakeController`: Deterministic 6-axis vibration (3 position + 3 rotation) driven by seeded sine frequencies. Envelope scales with speed and suspension compression.
- `CameraTransformComposer`: Quaternion composition pipeline (base × seat × yaw × pitch × motionPitch × motionRoll × shake). Allocation-free with module-scoped working buffers.
- `CameraInputManager`: Owns all DOM input for the camera system — pointer-lock lifecycle, mouse deltas, one-frame command pulses (C/V/F4/F5/M/N). Never touches vehicle keys (WASD).
- `CameraMath`: Frame-rate-independent exponential damping, safe quaternion math (normalize, compose).

### `src/rendering/engine/`

- `EngineFactory`: Attempts WebGPU first, falls back to WebGL. Returns `EngineRuntime` with type tagging.
- `EngineType`: Type definitions for engine type discriminator.

### `src/rendering/scene/`

- `NightScene`: Creates a complete night-time 3D scene with ground, road, props, lighting, and fog.

### `src/rendering/camera/`

- `DebugCameraController`: WASD+mouse free camera for development exploration (toggled with F4).

### `src/rendering/vehicle/`

- `WheelVisualSynchronizer`: Provisional wheel cylinders, synced from `WheelState` (steer yaw + tilt).
- `VehicleCabinVisual`: Placeholder cabin geometry. Toggles visibility between driver mode (cabin visible, chassis hidden) and chase/debug mode (chassis visible, cabin hidden).
- `CabinAnchorRegistry`: Creates 16 named `TransformNode` anchors from `CabinConfig`. Each anchor is a local attachment point for cabin props.
- `CabinMaterials`: Frozen record of `StandardMaterial` instances (charcoal/amber palette). No textures — placeholder only.
- `DashboardVisual`: Placeholder cabin shell geometry.
- `SteeringWheelVisual`: Three-spoke torus + hub + spokes. Driven by processed vehicle steering angle with configurable ratio (15.5:1).
- `InstrumentClusterVisual`: Speedometer, tachometer (estimated), and indicator gauges. Needles rotate based on `VehicleMotionState`.
- `EstimatedEngineSpeedSource`: Placeholder RPM estimation for tachometer display.
- `InstrumentMath`: Speed-to-needle-angle mapping.

### `src/rendering/lifecycle/`

- `DisposableStore`: Type-safe resource tracking and disposal.

### `src/ui/`

- `LoadingScreen`: HTML-based loading overlay with status updates.
- `ErrorScreen`: HTML-based error overlay with escape and reload.
- `CameraControlsOverlay`: Mode indicator, pointer-lock prompt, accessibility state display.

### `src/debug/`

- `DebugPanel`: In-game overlay with FPS, engine type, mesh count, camera telemetry, etc. Toggled with F1.
- `WheelDebugRenderer`: Contact-point debug spheres (F3 toggle).
- `CabinDebugRenderer`: Anchor gizmo debug renderer (F5 toggle, dev only).
- `CameraDebugMetrics`: Camera telemetry snapshot for the debug panel.

### `src/input/`

- `InputManager`: Merges keyboard/pointer sources into `VehicleInputState`.
- `InputSmoother`: Applies response/return-speed smoothing to steering, throttle and brake.
- `KeyboardVehicleInput`: Maps WASD/Space to input state.

### `src/vehicle/`

- `VehicleController`: Orchestrates raycast wheels, suspension, tire forces, engine/brake/handbrake, aero drag and telemetry on the chassis body.
- `WheelRaycastSystem` / `SuspensionSystem` / `SteeringSystem` / `TireForceSystem`: Pure per-wheel physics steps.
- `WheelConfig`, `WheelState`, `VehicleMath`: Types, telemetry and vector helpers.
- `ChassisController` / `ChassisConfig` / `ChassisState`: Phase 2 chassis primitives (superseded by `VehicleController`).

### `src/config/`

- `GameConfig`, `GraphicsConfig`, `PhysicsConfig`: Strict defaults.
- `vehicleConfig.ts`: `defaultVehicleConfig` + `makeWheel` tuning table (used by `VehicleController`).
- `cameraConfig.ts`: `DriverCameraConfig` with seat, FOV, limits, smoothing, motion, chase, vibration tuning + `validateCameraConfig()`.
- `cabinConfig.ts`: `CabinConfig` with dimensions, palette, anchors, instrument ranges + `validateCabinConfig()`.
