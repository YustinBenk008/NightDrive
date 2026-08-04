# Physics Corrections Design

## Goal

Correct the vehicle physics defects found during the NightDrive audit while
preserving the current raycast-wheel architecture and driving controls.

## Scope

The change covers five related defects:

1. Point velocities must be computed from an offset relative to the rigid
   body's world center of mass, never from an absolute world position.
2. The configured chassis center-of-mass offset must be applied to Rapier's
   mass properties.
3. Fixed vehicle steps must receive the configured fixed timestep instead of
   the render-frame delta.
4. Rapier's integration timestep must be set from the same physics config used
   by the accumulator.
5. Physics configuration and documentation must expose one authoritative set
   of timestep and substep values.

No vehicle tuning, control mapping, rendering behavior, or unrelated
architecture will change.

## Design

### Point velocity

`pointVelocity` will continue to implement `v + omega x r`, with its third
argument explicitly documented and named as an offset from the center of mass.
`VehicleController` will read `body.worldCom()` once per fixed step and subtract
it from wheel anchors and contact points before calculating their velocities.
This makes suspension and tire forces invariant under world translation and
also remains correct when the configured local COM is not at the body origin.

### Chassis mass properties

The chassis collider will retain its current geometry, location, total mass,
friction, and restitution. Its mass properties will assign the configured
`centerOfMassOffset` as the local center of mass while using the cuboid's
principal inertia for the configured mass. This lowers the physical COM
without moving the collider or visual mesh.

### Fixed-step time flow

`GameApplication` will call `VehicleController.step(input, fixedTimestep)` for
every accumulator substep. The render delta remains responsible only for
advancing the accumulator and smoothing frame-level input. Consequently,
`reverseEngageDelay` advances in simulation seconds at the same rate at 30,
60, and 120 FPS.

### Rapier timestep and configuration

`PhysicsWorld.create` will set the Rapier world timestep from
`PhysicsConfig.fixedTimestep`. `defaultPhysicsConfig` remains the authoritative
runtime physics configuration. The duplicate physics block in `GameConfig`
will be removed, and the timestep documentation will be updated from ten to
the actual eight maximum substeps.

## Testing

Regression coverage will verify:

- Point velocity is translation invariant when callers provide COM-relative
  offsets.
- Identical turning scenarios behave equivalently at different world
  translations.
- The Rapier body reports the configured local center of mass.
- Reverse engagement uses fixed simulation time under frames containing
  different numbers of substeps.
- `PhysicsWorld` applies a non-default configured timestep.
- Existing unit, browser, typecheck/build, formatting, and lint checks continue
  to pass.

## Error handling and compatibility

Existing vehicle-config validation remains the fail-fast boundary. No new
runtime fallback is needed because all corrected values are already required
and validated. The public gameplay controls and default 60 Hz behavior remain
compatible.
