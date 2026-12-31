import { describe, expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { generateRoadNetwork } from '@/road/RoadGenerator';
import { createRoadMeshBuilder } from '@/road/RoadMeshBuilder';
import { defaultProceduralRoadConfig } from '@/road/RoadSegment';
import { NightScene } from '@/rendering/scene/NightScene';
import { defaultGraphicsConfig } from '@/config/graphicsConfig';

describe('RoadMeshBuilder', () => {
  it('builds straight boxes, curve ribbons, and thin-instanced centerline dividers', () => {
    const engine = new NullEngine();
    engine.getCaps().instancedArrays = true;
    const scene = new Scene(engine);
    try {
      const roadMat = new StandardMaterial('roadMat', scene);
      const divMat = new StandardMaterial('divMat', scene);
      const factory = createRoadMeshBuilder(roadMat, divMat);

      const network = generateRoadNetwork({
        ...defaultProceduralRoadConfig,
        maxSegments: 25,
      });
      const segments = Array.from(network.segments.values());
      const straight = segments.find((s) => s.type === 'straight')!;
      const curve = segments.find((s) => s.type === 'curve')!;

      const straightMesh = factory.buildSegmentMesh(straight, scene);
      expect(straightMesh.name).toBe(`road_seg_${straight.id}`);
      expect(straightMesh.material).toBe(roadMat);
      expect(straightMesh.getTotalVertices()).toBe(24); // Box geometry

      const curveMesh = factory.buildSegmentMesh(curve, scene);
      expect(curveMesh.name).toBe(`road_seg_${curve.id}`);
      expect(curveMesh.material).toBe(roadMat);
      // 33 stations × 2 edges = 66 vertices on the ribbon
      expect(curveMesh.getTotalVertices()).toBeGreaterThanOrEqual(66);

      const dividers = factory.buildDividerMesh([straight, curve], scene, 'test_div');
      expect(dividers).not.toBeNull();
      expect(dividers!.thinInstanceCount).toBeGreaterThan(10);
      expect(dividers!.material).toBe(divMat);
    } finally {
      scene.dispose();
      engine.dispose();
    }
  });

  it('returns null divider mesh for segments with markingMode=none', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    try {
      const roadMat = new StandardMaterial('roadMat', scene);
      const divMat = new StandardMaterial('divMat', scene);
      const factory = createRoadMeshBuilder(roadMat, divMat);

      const network = generateRoadNetwork({ ...defaultProceduralRoadConfig, maxSegments: 60 });
      const junction = Array.from(network.segments.values()).find((s) => s.type === 'junction')!;
      expect(factory.buildDividerMesh([junction], scene)).toBeNull();
    } finally {
      scene.dispose();
      engine.dispose();
    }
  });

  it('integrates cleanly with NightScene procedural road mode and ground recentering', () => {
    const engine = new NullEngine();
    const network = generateRoadNetwork({ ...defaultProceduralRoadConfig, maxSegments: 16 });
    const night = NightScene.create(engine, defaultGraphicsConfig, undefined, {
      network,
      streamed: true,
    });
    try {
      const scene = night.get();
      expect(night.getRoadMaterial()).toBeDefined();
      expect(night.getDividerMaterial()).toBeDefined();
      night.updateGroundPosition(150, -80);
      const ground = scene.getMeshByName('ground')!;
      expect(ground.position.x).toBe(150);
      expect(ground.position.z).toBe(-80);
    } finally {
      night.dispose();
      engine.dispose();
    }
  });
});
