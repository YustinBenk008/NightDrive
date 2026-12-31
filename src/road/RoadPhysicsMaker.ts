import type RAPIER from '@dimforge/rapier3d-compat';
import { CollisionGroups, interactionGroups } from '@/physics/collision/CollisionGroups';
import {
  computeRightNormalXZ,
  computeTangent,
  sampleBezier,
  tangentToYawQuaternion,
} from './RoadMath';
import type { RoadSegment, Vec3 } from './RoadSegment';
import { ROAD_THICKNESS } from './RoadSegment';

const CURVE_PHYSICS_SAMPLES = 24;
const GROUND_Y = -0.5;
const GROUND_HALF_THICKNESS = 0.25;

export interface CurveTrimeshGeometry {
  readonly vertices: Float32Array;
  readonly indices: Uint32Array;
}

export interface RoadPhysicsMaker {
  createSegmentCollider(segment: RoadSegment, world: RAPIER.World): RAPIER.RigidBody;
  createGroundCollider(world: RAPIER.World, extent: number): RAPIER.RigidBody;
  recenterGroundCollider(body: RAPIER.RigidBody, position: Vec3): void;
}

/**
 * Pure helper generating upward-facing trimesh buffers for a curved road
 * segment's drivable surface at `y = ROAD_THICKNESS`.
 */
export function buildCurveTrimeshGeometry(
  segment: RoadSegment,
  samples = CURVE_PHYSICS_SAMPLES,
): CurveTrimeshGeometry {
  const count = Math.max(2, Math.floor(samples));
  const halfWidth = segment.width * 0.5;
  const vertices = new Float32Array((count + 1) * 2 * 3);
  const indices = new Uint32Array(count * 2 * 3);

  for (let i = 0; i <= count; i++) {
    const t = i / count;
    const pt = sampleBezier(segment.controlPoints, t);
    const tangent = computeTangent(segment.controlPoints, t);
    const right = computeRightNormalXZ(tangent);

    const base = i * 6;
    // Left vertex
    vertices[base] = pt.x - right.x * halfWidth;
    vertices[base + 1] = pt.y + ROAD_THICKNESS;
    vertices[base + 2] = pt.z - right.z * halfWidth;
    // Right vertex
    vertices[base + 3] = pt.x + right.x * halfWidth;
    vertices[base + 4] = pt.y + ROAD_THICKNESS;
    vertices[base + 5] = pt.z + right.z * halfWidth;
  }

  for (let i = 0; i < count; i++) {
    const l0 = i * 2;
    const r0 = l0 + 1;
    const l1 = l0 + 2;
    const r1 = l0 + 3;
    const idx = i * 6;
    // Winding chosen so triangle normals face +Y in right-handed Rapier space.
    indices[idx] = l0;
    indices[idx + 1] = r1;
    indices[idx + 2] = r0;
    indices[idx + 3] = l0;
    indices[idx + 4] = l1;
    indices[idx + 5] = r1;
  }

  return { vertices, indices };
}

/**
 * Builds Rapier static colliders for procedural road segments (cuboids for
 * straights/junctions, trimeshes for curves) and the dynamic ground plane.
 */
export function createRoadPhysicsMaker(rapier: typeof RAPIER): RoadPhysicsMaker {
  const worldGroups = interactionGroups(
    CollisionGroups.WORLD,
    CollisionGroups.VEHICLE | CollisionGroups.TRIGGER,
  );

  const createSegmentCollider = (segment: RoadSegment, world: RAPIER.World): RAPIER.RigidBody => {
    if (segment.type === 'curve') {
      const { vertices, indices } = buildCurveTrimeshGeometry(segment);
      const body = world.createRigidBody(rapier.RigidBodyDesc.fixed());
      const collider = world.createCollider(rapier.ColliderDesc.trimesh(vertices, indices), body);
      collider.setCollisionGroups(worldGroups);
      return body;
    }

    const cx = (segment.startPoint.x + segment.endPoint.x) * 0.5;
    const cz = (segment.startPoint.z + segment.endPoint.z) * 0.5;
    const rot = tangentToYawQuaternion(segment.startTangent);
    const body = world.createRigidBody(
      rapier.RigidBodyDesc.fixed()
        .setTranslation(cx, segment.startPoint.y + ROAD_THICKNESS * 0.5, cz)
        .setRotation(rot),
    );
    const collider = world.createCollider(
      rapier.ColliderDesc.cuboid(segment.width * 0.5, ROAD_THICKNESS * 0.5, segment.length * 0.5),
      body,
    );
    collider.setCollisionGroups(worldGroups);
    return body;
  };

  const createGroundCollider = (world: RAPIER.World, extent: number): RAPIER.RigidBody => {
    const half = Math.max(extent * 0.5, 10);
    const body = world.createRigidBody(rapier.RigidBodyDesc.fixed().setTranslation(0, GROUND_Y, 0));
    const collider = world.createCollider(
      rapier.ColliderDesc.cuboid(half, GROUND_HALF_THICKNESS, half),
      body,
    );
    collider.setCollisionGroups(worldGroups);
    return body;
  };

  const recenterGroundCollider = (body: RAPIER.RigidBody, position: Vec3): void => {
    body.setTranslation({ x: position.x, y: GROUND_Y, z: position.z }, true);
  };

  return {
    createSegmentCollider,
    createGroundCollider,
    recenterGroundCollider,
  };
}
