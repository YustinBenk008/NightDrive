import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Scene } from '@babylonjs/core/scene';
import {
  computeRightNormalXZ,
  computeTangent,
  sampleBezier,
  tangentToYawQuaternion,
} from './RoadMath';
import type { RoadSegment } from './RoadSegment';
import { ROAD_THICKNESS } from './RoadSegment';

const CURVE_RENDER_SAMPLES = 32;
const DIVIDER_STEP_METERS = 4;

export interface RoadMeshFactory {
  buildSegmentMesh(segment: RoadSegment, scene: Scene): Mesh;
  buildSegmentMeshes(segments: readonly RoadSegment[], scene: Scene): Mesh[];
  buildDividerMesh(segments: readonly RoadSegment[], scene: Scene, name?: string): Mesh | null;
}

function buildStraightMesh(segment: RoadSegment, scene: Scene, material: StandardMaterial): Mesh {
  const mesh = MeshBuilder.CreateBox(
    `road_seg_${segment.id}`,
    {
      width: segment.width,
      height: ROAD_THICKNESS,
      depth: segment.length,
    },
    scene,
  );
  const cx = (segment.startPoint.x + segment.endPoint.x) * 0.5;
  const cz = (segment.startPoint.z + segment.endPoint.z) * 0.5;
  mesh.position.set(cx, ROAD_THICKNESS * 0.5, cz);
  const q = tangentToYawQuaternion(segment.startTangent);
  mesh.rotationQuaternion = new Quaternion(q.x, q.y, q.z, q.w);
  mesh.receiveShadows = true;
  mesh.material = material;
  mesh.isPickable = false;
  mesh.freezeWorldMatrix();
  return mesh;
}

function buildCurveMesh(segment: RoadSegment, scene: Scene, material: StandardMaterial): Mesh {
  const halfWidth = segment.width * 0.5;
  const leftPath: Vector3[] = [];
  const rightPath: Vector3[] = [];

  for (let i = 0; i <= CURVE_RENDER_SAMPLES; i++) {
    const t = i / CURVE_RENDER_SAMPLES;
    const pt = sampleBezier(segment.controlPoints, t);
    const tangent = computeTangent(segment.controlPoints, t);
    const right = computeRightNormalXZ(tangent);

    leftPath.push(
      new Vector3(pt.x - right.x * halfWidth, pt.y + ROAD_THICKNESS, pt.z - right.z * halfWidth),
    );
    rightPath.push(
      new Vector3(pt.x + right.x * halfWidth, pt.y + ROAD_THICKNESS, pt.z + right.z * halfWidth),
    );
  }

  const mesh = MeshBuilder.CreateRibbon(
    `road_seg_${segment.id}`,
    {
      pathArray: [leftPath, rightPath],
      sideOrientation: Mesh.DOUBLESIDE,
    },
    scene,
  );
  mesh.receiveShadows = true;
  mesh.material = material;
  mesh.isPickable = false;
  mesh.freezeWorldMatrix();
  return mesh;
}

function composeMarkingMatrix(
  x: number,
  y: number,
  z: number,
  yaw: number,
  scaleX = 1,
  scaleZ = 1,
): Matrix {
  const rotation = new Quaternion(0, Math.sin(yaw * 0.5), 0, Math.cos(yaw * 0.5));
  const result = new Matrix();
  Matrix.ComposeToRef(new Vector3(scaleX, 1, scaleZ), rotation, new Vector3(x, y, z), result);
  return result;
}

/**
 * Factory creating Babylon.js road geometry (box straights, Bézier ribbons,
 * and thin-instanced white centerline dashes + roadside edge lines) using
 * shared scene materials.
 */
export function createRoadMeshBuilder(
  material: StandardMaterial,
  dividerMaterial: StandardMaterial,
): RoadMeshFactory {
  const buildSegmentMesh = (segment: RoadSegment, scene: Scene): Mesh => {
    if (segment.type === 'curve') {
      return buildCurveMesh(segment, scene, material);
    }
    return buildStraightMesh(segment, scene, material);
  };

  const buildSegmentMeshes = (segments: readonly RoadSegment[], scene: Scene): Mesh[] => {
    return segments.map((segment) => buildSegmentMesh(segment, scene));
  };

  const buildDividerMesh = (
    segments: readonly RoadSegment[],
    scene: Scene,
    name = 'road_dividers',
  ): Mesh | null => {
    const matrices: Matrix[] = [];

    for (const segment of segments) {
      if (segment.markingMode !== 'centerline_dashed') continue;
      const count = Math.floor(segment.length / DIVIDER_STEP_METERS);
      if (count <= 0) continue;

      const edgeOffset = Math.max(segment.width * 0.5 - 0.32, 1.5);
      const edgeStepLength = (segment.length / count) * 1.04;

      for (let i = 0; i < count; i++) {
        const t = (i + 0.5) / count;
        const pt = sampleBezier(segment.controlPoints, t);
        const tangent = computeTangent(segment.controlPoints, t);
        const right = computeRightNormalXZ(tangent);
        const yaw = Math.atan2(tangent.x, tangent.z);
        const y = pt.y + ROAD_THICKNESS + 0.012;

        // Crisp white dashed centerline (every other step for authentic European spacing)
        if (i % 2 === 0) {
          matrices.push(composeMarkingMatrix(pt.x, y, pt.z, yaw, 0.9, 1.75));
        }

        // Continuous subtle white shoulder edge lines on both sides
        matrices.push(
          composeMarkingMatrix(
            pt.x - right.x * edgeOffset,
            y,
            pt.z - right.z * edgeOffset,
            yaw,
            0.7,
            edgeStepLength,
          ),
        );
        matrices.push(
          composeMarkingMatrix(
            pt.x + right.x * edgeOffset,
            y,
            pt.z + right.z * edgeOffset,
            yaw,
            0.7,
            edgeStepLength,
          ),
        );
      }
    }

    if (matrices.length === 0) return null;

    const master = MeshBuilder.CreateBox(name, { width: 0.14, height: 0.018, depth: 1 }, scene);
    master.material = dividerMaterial;
    master.isPickable = false;
    master.thinInstanceAdd(matrices);
    master.freezeWorldMatrix();
    return master;
  };

  return {
    buildSegmentMesh,
    buildSegmentMeshes,
    buildDividerMesh,
  };
}
