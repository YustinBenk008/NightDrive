# Driver Camera

First-person camera that renders the driver's view from inside the cabin.

## Axis Convention

World axes: **+x = right**, **+y = up**, **+z = forward** (vehicle heading).
The camera's world-space forward is +z in Babylon's default left-handed scene;
no 180° yaw conversion is applied anywhere in the camera/composer/cabin stack.

## Transform Hierarchy

The driver camera composes its world transform by multiplying a chain of
quaternion rotations and adding position offsets. The full pipeline per frame:

```
VehicleVisualRoot
  └─ seat anchor (local offset: -0.32, 0.82, 0.56 m)
      └─ base (smoothed visual root position/rotation)
          └─ look (head yaw → head pitch)
              └─ motion (acceleration pitch + braking pitch → curve roll)
                  └─ shake (6-axis vibration)
                      └─ Babylon UniversalCamera
```

After composition, the world transform is written directly to the Babylon
camera without any yaw conversion: the composer, all camera channels, and
Babylon's default left-handed scene agree that the camera's world-space forward
is **+z** (the vehicle's forward). No 180° flip is ever applied. A past bug
applied a `YAW_PI` flip assuming "Babylon cameras look along −z"; that was
false and pointed the driver camera backward into the cabin. The convention is
pinned by regression tests in
`tests/unit/camera/DriverCameraController.test.ts` and exposed as the
`cameraForwardX/Y/Z` debug-panel telemetry.

## Configuration

All tuning lives in `src/config/cameraConfig.ts` (`defaultCameraConfig`).

| Parameter                               | Default             | Description                             |
| --------------------------------------- | ------------------- | --------------------------------------- |
| `fov`                                   | 1.12 rad (~64°)     | Vertical field of view                  |
| `speedFovDelta`                         | 0.1 rad             | Max FOV increase at 40 m/s              |
| `minZ` / `maxZ`                         | 0.08 / 500 m        | Near and far clip planes                |
| `yawLimitLeftDeg` / `yawLimitRightDeg`  | 110° / 110°         | Max horizontal head rotation            |
| `pitchLimitUpDeg` / `pitchLimitDownDeg` | 50° / 42°           | Max vertical head rotation              |
| `lookSensitivity`                       | 0.0022 rad/px       | Mouse movement → radians                |
| `smoothing.base`                        | 14                  | Base transform smoothing rate           |
| `smoothing.look`                        | 20                  | Head look smoothing rate                |
| `smoothing.motion`                      | 10                  | Secondary motion smoothing rate         |
| `smoothing.shake`                       | 24                  | Vibration envelope smoothing rate       |
| `seat.position`                         | (-0.32, 0.82, 0.56) | Driver seat offset in vehicle space (m) |
| `seat.rotation`                         | (0, 0, 0, 1)        | Driver seat orientation (identity)      |
| `vibration.seed`                        | 271828              | Deterministic seed for sine phases      |

## Input Lifecycle

1. `CameraInputManager` listens to DOM events on the game canvas:
   - **Canvas click** → `requestPointerLock()` (driver mode only)
   - **Pointer lock** → `mousemove` events accumulate `movementX/Y` deltas
   - **Escape** → browser releases pointer lock, stale deltas cleared
   - **Key pulses** (one-frame): C (cycle mode), V (recenter), M (reduced motion), N (vibration), F4 (debug, dev), F5 (anchor debug, dev)
2. `poll()` returns a fresh `CameraInputState` per frame and resets all pulses.
3. `CameraManager.update()` reads the state, processes mode transitions, and
   forwards the input to the active controller.

## Smoothing

All channels use frame-rate-independent exponential damping:

```
alpha = 1 - exp(-response * dt)
current += (target - current) * alpha
```

Delta time is clamped to 0–0.1 s to prevent visual snaps after long stalls.
Quaternions are smoothed with nlerp (normalized lerp), keeping the short arc.

## Motion Channels

`CameraMotionController` reads `VehicleMotionState` each frame and produces
independently smoothed offsets:

| Channel             | Source                                     | Max (default) |
| ------------------- | ------------------------------------------ | ------------- |
| Acceleration pitch  | Positive longitudinal acceleration         | 2°            |
| Braking pitch       | Negative longitudinal acceleration         | 2°            |
| Curve roll          | Lateral speed                              | 5°            |
| Vertical offset     | Suspension compression deviation from rest | 0.1 m         |
| Longitudinal offset | Acceleration magnitude                     | 0.02 m        |
| Dynamic FOV         | Speed (0–40 m/s mapped to base + Δ)        | ~2°           |

All channels are scaled by `motionIntensity` (0–1) and halved when
`reducedMotion` is enabled.

## Reduced Motion

When `reducedMotion` is true:

- All motion channels are scaled by 0.5×
- Dynamic FOV is disabled
- Shake is unaffected (has its own toggle via `vibrationEnabled`)

## Update Order

Per frame (driven by `VehiclePresentation.update()`):

1. Poll camera input
2. Toggle cabin debug (F5 pulse)
3. Update wheel visuals
4. Update cabin visual
5. Update steering wheel
6. Update instrument cluster
7. **Update camera manager** → forwards to active controller
8. Toggle cabin/chassis visibility based on mode
9. Update overlay
10. Update cabin debug renderer (if enabled)
