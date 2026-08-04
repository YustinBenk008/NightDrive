# Vehicle Controller

## Overview

`VehicleController` drives a rigid chassis using **4 raycast wheels** (Phase 3). Each physics tick it:

1. Casts a ray from each wheel anchor toward the ground.
2. Computes suspension force (spring + damper) for wheels in contact.
3. Computes a speed-reduced steer angle for the front wheels.
4. Applies engine / brake / handbrake forces.
5. Computes tire forces at the contact point (friction ellipse + lateral slip).
6. Applies aerodynamic drag at the center of mass.

## Data flow

```
input (VehicleInputState)
  → SteeringSystem      steer angle
  → WheelRaycastSystem  per-wheel RayHit
  → SuspensionSystem    suspension force
  → TireForceSystem     tire forces (budget)
  → body.addForce at contact points (+ resetForces each tick)
  → WheelState telemetry (readonly)
```

## Modules

| File                                | Responsibility                                                                                      |
| ----------------------------------- | --------------------------------------------------------------------------------------------------- |
| `src/vehicle/WheelConfig.ts`        | `WheelId`, `WheelAnchor`, `WheelConfig` (radius, suspension, grips, driven/steered/handbrake flags) |
| `src/vehicle/WheelRaycastSystem.ts` | `RaycastFn` + `castWheelRay` (ray origin = anchor - suspension rest)                                |
| `src/vehicle/SuspensionSystem.ts`   | `computeSuspensionForce` = k·(depth) + damping·(rate), clamp to ±damping                            |
| `src/vehicle/SteeringSystem.ts`     | `computeSteerAngle` with high-speed reduction                                                       |
| `src/vehicle/TireForceSystem.ts`    | longitudinal/lateral forces sharing a friction-ellipse budget                                       |
| `src/vehicle/VehicleController.ts`  | orchestration + body integration                                                                    |
| `src/vehicle/WheelState.ts`         | telemetry (`WheelStateData`, `zeroWheelState`)                                                      |
| `src/vehicle/VehicleMath.ts`        | vector helpers (dot, addVec, scaleVec, pointVelocity)                                               |

## Tuning

All numbers live in `src/config/vehicleConfig.ts` (`defaultVehicleConfig`). Notable values:

| Parameter                             | Value                     | Notes                                      |
| ------------------------------------- | ------------------------- | ------------------------------------------ |
| mass / COM y                          | 1350 kg / −0.42           | low COM reduces pitch/roll and rear lift   |
| wheelbase / trackWidth                | 2.6 / 0.78                | wheel anchor y = −0.3                      |
| front spring / damping (C/R)          | 60000 / 5200 / 4800       | firmer for dive control                    |
| rear spring / damping (C/R)           | 52000 / 4800 / 6000       | strong rebound stops tail lift             |
| longitudinalGrip / lateralGrip        | 1.3 / front 2.0, rear 1.8 |                                            |
| lateralStiffness                      | 1.5                       | tanh slip model (progressive grip→slide)   |
| engineForce / reverseForce            | 7000 / 3000               |                                            |
| maxForward / maxReverse               | 50 / 10 m/s               |                                            |
| brakeForce / brakeBiasFront           | 8000 / 0.65               | 65% front so braking doesn't lift the tail |
| reverseEngageSpeed / Delay            | 0.25 m/s / 0.4 s          | brake must be held at rest to reverse      |
| handbrakeForce / gripMultiplier       | 6000 / 0.45               |                                            |
| maxSteerAngle / highSpeedSteerAngle   | 0.5 / 0.12 rad            | reduction above 22 m/s                     |
| aeroDrag / downforceCoefficient       | 0.6 / 4.0                 | downforce F = c·v² at COM                  |
| maxSuspensionForce                    | 8000 N/wheel              | prevents launch from bumps                 |
| maxAngularSpeed                       | 5 rad/s                   | soft spin/flip cap                         |
| yawDampingTorque / maxYawAssistTorque | 1200 / 4000 N·m           | bicycle-model yaw stabiliser               |

`validateVehicleConfig()` enforces the wheel layout, per-axle values and ranges at construction.

## Brake / reverse semantics

- The service brake is split by axle (`brakeBiasFront` to the front), so
  braking stops the car hard without pitching the nose down and lifting the
  tail.
- While moving forward above `reverseEngageSpeed`, brake force opposes motion.
- Below that speed the car enters a transition zone: it stops being braked
  but does not reverse until the brake has been held for `reverseEngageDelay`
  seconds — a quick S tap never flips it into reverse.
- Handbrake opposes the sign of the current velocity and reduces lateral grip
  via `handbrakeGripMultiplier` (0.45).

## Stability assists (mild, configurable)

- **Yaw stabiliser** (`yawDampingTorque`, `maxYawAssistTorque`): computes the
  kinematic yaw rate the steering requests (bicycle model) and applies a
  small opposing torque when the actual yaw rate exceeds it. Reduces
  nervousness without blocking intentional drift.
- **Downforce** (`downforceCoefficient`): F = c·v² at the COM, adds planted
  high-speed feel.
- **Angular velocity cap** (`maxAngularSpeed`): soft clamp that stops violent
  flips/spins while leaving normal rotation untouched.

## Force limits

- `maxSuspensionForce` clamps each wheel's suspension force so bumps cannot
  launch the car.
- Tyre forces are already bounded by the friction ellipse / grip limits.
- Rolling resistance only opposes actual rolling motion (ramps in over the
  first m/s) — without this the car crept backward at rest.

## Rapier gotchas

- **Force accumulation**: in rapier3d-compat 0.19.3, forces applied to a body persist across
  `world.step()`. `VehicleController` therefore calls `body.resetForces(true)` and
  `body.resetTorques(true)` at the start of every tick.
- **Spawn rotation**: pass `RigidBodyDesc.setRotation(...)` — setting only the mesh rotation
  does not rotate the physics body.
- **Steering axes**: wheel forward/right axes are rotated by the steer angle (cos/sin around
  the up axis); rotating only the wheel mesh visually is not enough.

## Debugging

- `F3` toggles contact-point spheres (`WheelDebugRenderer`): green = contact, orange = airborne.
- The debug panel shows `speed`, `velY`, `accel`, `pitch`, `roll`, `angVel`,
  `handbrake`, `steer`, per-axle `frontComp`/`rearComp` and `frontLoad`/`rearLoad`,
  plus total `driveF`/`brakeF`/`latF` wheel forces.
