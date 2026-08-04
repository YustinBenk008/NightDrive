import type { Vec3 } from './VehicleMath';
import { clamp } from './VehicleMath';

/**
 * Result of a single world ray cast, in a physics-engine-agnostic form so
 * the system can be unit-tested with a fake ray function.
 */
export interface RayHit {
  readonly hit: boolean;
  readonly timeOfImpact: number;
  readonly normal: Vec3;
}

export type RaycastFn = (origin: Vec3, direction: Vec3, maxToi: number) => RayHit;

export interface WheelRaycastInput {
  /** Suspension top (anchor) in world space. */
  readonly anchorWorld: Vec3;
  /** World-space down direction (unit length). */
  readonly down: Vec3;
  readonly restLength: number;
  readonly travel: number;
  readonly radius: number;
}

export interface WheelRaycastOutput {
  readonly contact: boolean;
  /** 0 (fully extended) .. 1 (fully compressed). */
  readonly compression: number;
  readonly contactPoint: Vec3;
  readonly normal: Vec3;
}

/**
 * Casts a ray from the suspension anchor down the spring axis and converts
 * the hit into a suspension compression ratio.
 *
 * Geometry: the tyre bottom rests `restLength + radius` below the anchor
 * when the spring is fully extended. A hit closer than that compresses the
 * spring; `compression = (restLength + radius - toi) / travel`.
 */
export function castWheelRay(input: WheelRaycastInput, cast: RaycastFn): WheelRaycastOutput {
  const maxToi = input.restLength + input.travel + input.radius;
  const hit = cast(input.anchorWorld, input.down, maxToi);

  if (!hit.hit) {
    return {
      contact: false,
      compression: 0,
      contactPoint: {
        x: input.anchorWorld.x + input.down.x * maxToi,
        y: input.anchorWorld.y + input.down.y * maxToi,
        z: input.anchorWorld.z + input.down.z * maxToi,
      },
      normal: { x: 0, y: 1, z: 0 },
    };
  }

  const compression = clamp(
    (input.restLength + input.radius - hit.timeOfImpact) / input.travel,
    0,
    1,
  );
  const contactPoint = {
    x: input.anchorWorld.x + input.down.x * hit.timeOfImpact,
    y: input.anchorWorld.y + input.down.y * hit.timeOfImpact,
    z: input.anchorWorld.z + input.down.z * hit.timeOfImpact,
  };

  return {
    contact: true,
    compression,
    contactPoint,
    normal: hit.normal,
  };
}
