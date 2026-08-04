# Physics Timestep

## Overview

The simulation uses a **fixed timestep accumulator** pattern. Physics runs at a constant rate independent of the render loop.

## Constants

```ts
PhysicsRate: 60 Hz (dt = 1/60 ≈ 0.0167)
Max steps per frame: 8
```

Both the fixed-step accumulator and Rapier's internal integration timestep use
the values from `src/config/physicsConfig.ts`.

## Algorithm

```
accumulator += frameTime
while (accumulator >= PHYSICS_DT && stepCount < MAX_STEPS) {
  updateFixed(PHYSICS_DT)
  accumulator -= PHYSICS_DT
  stepCount++
}
interpolationAlpha = accumulator / PHYSICS_DT
render(interpolationAlpha)
```

## Why fixed timestep?

- Deterministic physics across frame rates
- Avoids tunneling at low FPS
- Consistent vehicle feel

## Spiraling prevention

Max steps per frame limits simulation time if the browser stalls. Beyond the limit, remaining accumulator is discarded.
