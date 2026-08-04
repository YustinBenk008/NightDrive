# Placeholder Cabin

The late-1980s cabin is a placeholder implementation that provides visual
context for the first-person driver camera. All geometry will be replaced
by final Blender art in a future phase.

## Approximate Dimensions

| Axis       | Size (m) |
| ---------- | -------- |
| Width (x)  | 1.55     |
| Height (y) | 1.1      |
| Length (z) | 3.1      |

These are configurable via `cabinConfig.dimensions`.

## Named Anchors

16 `TransformNode` anchors are positioned relative to the cabin root. Each
anchor is a named attachment point for future cabin props, instruments,
or Blender-imported meshes.

| Anchor          | Position (x, y, z)  | Purpose                    |
| --------------- | ------------------- | -------------------------- |
| `driverCamera`  | (-0.32, 0.82, 0.56) | Camera origin (driver eye) |
| `steeringWheel` | (-0.32, 0.52, 0.92) | Steering wheel mount       |
| `speedometer`   | (-0.44, 0.69, 1.04) | Speedometer gauge face     |
| `tachometer`    | (-0.18, 0.69, 1.04) | Tachometer gauge face      |
| `radio`         | (0, 0.53, 1.06)     | Radio unit                 |
| `digitalClock`  | (0.1, 0.67, 1.045)  | Digital clock display      |
| `centerMirror`  | (0, 1.02, 0.96)     | Center rearview mirror     |
| `leftMirror`    | (-0.78, 0.91, 0.72) | Left side mirror           |
| `rightMirror`   | (0.78, 0.91, 0.72)  | Right side mirror          |
| `note`          | (-0.04, 0.77, 1.07) | Note prop location         |
| `map`           | (0.28, 0.43, 0.77)  | Map prop location          |
| `dogFigurine`   | (0.24, 0.78, 1.11)  | Dog figurine prop          |
| `gearLever`     | (0.18, 0.25, 0.74)  | Gear shift lever           |
| `handbrake`     | (0.35, 0.22, 0.54)  | Handbrake lever            |
| `passengerSeat` | (0.34, 0.36, 0.22)  | Passenger seat position    |
| `rearSeats`     | (0, 0.36, -0.86)    | Rear seat area             |

All rotations are identity quaternions by default.

## Placeholder Materials

All materials are `StandardMaterial` instances with flat colors. No textures.

| Material          | Color                                 | Use                           |
| ----------------- | ------------------------------------- | ----------------------------- |
| `dashboard`       | Charcoal (0.055, 0.055, 0.06)         | Dashboard shell, gauge faces  |
| `upholstery`      | Dark brown (0.18, 0.17, 0.16)         | Seats, door panels            |
| `radio`           | Near-black (0.03, 0.03, 0.035)        | Radio unit body               |
| `metal`           | Brushed steel (0.35, 0.34, 0.32)      | Steering rim, spokes, trim    |
| `amberInstrument` | Amber (1, 0.43, 0.08)                 | Gauge needles, tick marks     |
| `greenIndicator`  | Green (0, 0.7, 0.15)                  | Headlight indicator           |
| `redWarning`      | Red (0.8, 0, 0)                       | Handbrake indicator           |
| `paper`           | Off-white (0.88, 0.84, 0.78)          | Note prop                     |
| `mirror`          | Dark reflective (0.1, 0.1, 0.12)      | Mirror surfaces               |
| `hoodPaint`       | Charcoal highlight (0.13, 0.13, 0.14) | Hood visible from driver view |

Materials are frozen after creation to prevent accidental mutation.

## What Blender Will Replace

- **All geometry**: The dashboard shell, hood, and any visible cabin surfaces
  are placeholder boxes and cylinders. Final meshes will be modeled in Blender.
- **Textures**: No UV mapping or textures exist. The final cabin will have
  diffuse, normal, and roughness maps.
- **Materials**: Placeholder `StandardMaterial` colors will be replaced by
  PBR materials with proper roughness/metallic workflows.
- **Props**: The steering wheel, gauges, and indicators are procedural
  geometry. Final versions will be imported from Blender.

## Visibility Behavior

- **Driver mode**: Cabin visible, chassis mesh hidden, wheel visuals hidden
- **Chase/debug mode**: Cabin hidden, chassis mesh visible, wheel visuals visible

The cabin root is parented to the vehicle's `vehicleVisualRoot` so it moves
and rotates with the chassis.
