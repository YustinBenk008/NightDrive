import { beforeAll, describe, expect, it } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import { CollisionGroups, interactionGroups } from '@/physics/collision/CollisionGroups';
import { generateRoadNetwork } from '@/road/RoadGenerator';
import { sampleBezier } from '@/road/RoadMath';
import { buildCurveTrimeshGeometry, createRoadPhysicsMaker } from '@/road/RoadPhysicsMaker';
import { defaultProceduralRoadConfig, ROAD_THICKNESS } from '@/road/RoadSegment';

let initialized = false;

async function ensureRapier(): Promise<void> {
  if (!initialized) {
    await RAPIER.init();
    initialized = true;
  }
}

describe('RoadPhysicsMaker', () => {
  beforeAll(ensureRapier);

  it('creates cuboid colliders for straights and trimesh colliders for curves with WORLD groups', () => {
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    const maker = createRoadPhysicsMaker(RAPIER);
    const network = generateRoadNetwork({ ...defaultProceduralRoadConfig, maxSegments: 30 });
    const segments = Array.from(network.segments.values());
    const straight = segments.find((s) => s.type === 'straight')!;
    const curve = segments.find((s) => s.type === 'curve')!;

    try {
      const expectedGroups = interactionGroups(
        CollisionGroups.WORLD,
        CollisionGroups.VEHICLE | CollisionGroups.TRIGGER,
      );

      const straightBody = maker.createSegmentCollider(straight, world);
      expect(straightBody.collider(0).collisionGroups()).toBe(expectedGroups);
      const t = straightBody.translation();
      expect(t.x).toBeCloseTo((straight.startPoint.x + straight.endPoint.x) * 0.5, 4);
      expect(t.z).toBeCloseTo((straight.startPoint.z + straight.endPoint.z) * 0.5, 4);

      const curveBody = maker.createSegmentCollider(curve, world);
      expect(curveBody.collider(0).collisionGroups()).toBe(expectedGroups);

      // Step once so Rapier updates broadphase/query pipeline, then raycast straight down onto curve midpoint.
      world.step();
      const mid = sampleBezier(curve.controlPoints, 0.5);
      const ray = new RAPIER.Ray(new RAPIER.Vector3(mid.x, 3, mid.z), new RAPIER.Vector3(0, -1, 0));
      const hit = world.castRayAndGetNormal(
        ray,
        5,
        true,
        undefined,
        interactionGroups(CollisionGroups.VEHICLE, CollisionGroups.WORLD),
      );
      expect(hit).not.toBeNull();
      expect(3 - hit!.timeOfImpact).toBeCloseTo(ROAD_THICKNESS, 2);
      expect(Math.abs(hit!.normal.y)).toBeGreaterThan(0.95);
    } finally {
      world.free();
    }
  });

  it('builds consistent vertex and index buffer sizes for curve trimeshes', () => {
    const network = generateRoadNetwork({ ...defaultProceduralRoadConfig, maxSegments: 25 });
    const curve = Array.from(network.segments.values()).find((s) => s.type === 'curve')!;
    const geom = buildCurveTrimeshGeometry(curve, 16);
    expect(geom.vertices.length).toBe((16 + 1) * 2 * 3);
    expect(geom.indices.length).toBe(16 * 2 * 3);
  });

  it('creates and recenters the dynamic ground collider', () => {
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    const maker = createRoadPhysicsMaker(RAPIER);
    try {
      const ground = maker.createGroundCollider(world, 600);
      expect(ground.translation().y).toBeCloseTo(-0.5, 5);

      maker.recenterGroundCollider(ground, { x: 250, y: 0, z: 400 });
      const moved = ground.translation();
      expect(moved.x).toBeCloseTo(250, 5);
      expect(moved.y).toBeCloseTo(-0.5, 5);
      expect(moved.z).toBeCloseTo(400, 5);
    } finally {
      world.free();
    }
  });
});
