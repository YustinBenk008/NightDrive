import type { Vec3 } from '@/vehicle/VehicleMath';
import { ROAD_THICKNESS } from '@/config/roadConfig';

export type { Vec3 };
export { ROAD_THICKNESS };

export type RoadSegmentType = 'straight' | 'curve' | 'junction';
export type MarkingMode = 'centerline_dashed' | 'none';
export type RoadSurface = 'asphalt';

/**
 * Pure geometric description of a single generated road segment.
 *
 * - `straight` and `junction` use 2 control points (`[start, end]`).
 * - `curve` uses 4 cubic Bézier control points (`[p0, p1, p2, p3]`).
 */
export interface RoadSegment {
  readonly id: number;
  readonly type: RoadSegmentType;
  readonly controlPoints: readonly Vec3[];
  readonly width: number;
  readonly length: number;
  readonly startPoint: Vec3;
  readonly endPoint: Vec3;
  readonly startTangent: Vec3;
  readonly endTangent: Vec3;
  readonly markingMode: MarkingMode;
  readonly surface: RoadSurface;
}

export interface RoadNetworkBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface RoadNetwork {
  readonly seed: number;
  readonly segments: ReadonlyMap<number, RoadSegment>;
  readonly generationOrder: readonly number[];
  readonly originId: number;
  readonly bounds: RoadNetworkBounds;
}

export interface ProceduralRoadConfig {
  readonly seed: number;
  readonly maxSegments: number;
  readonly roadWidth: number;
  readonly segmentLengthMin: number;
  readonly segmentLengthMax: number;
  readonly curveProbability: number;
  readonly curveAngleMin: number;
  readonly curveAngleMax: number;
  readonly curveRadiusMin: number;
  readonly junctionProbability: number;
  readonly junctionBranchLength: number;
}

export interface StreamingConfig {
  readonly tileSize: number;
  readonly renderRadius: number;
  readonly physicsRadius: number;
  readonly loadPerFrame: number;
  readonly unloadPerFrame: number;
}

export const defaultProceduralRoadConfig: ProceduralRoadConfig = {
  seed: 0x5eed,
  maxSegments: 160,
  roadWidth: 8,
  segmentLengthMin: 80,
  segmentLengthMax: 150,
  curveProbability: 0.45,
  curveAngleMin: 0.175, // ~10 deg
  curveAngleMax: 0.785, // ~45 deg
  curveRadiusMin: 45,
  junctionProbability: 0.18,
  junctionBranchLength: 90,
};

export const defaultStreamingConfig: StreamingConfig = {
  tileSize: 50,
  renderRadius: 200,
  physicsRadius: 300,
  loadPerFrame: 2,
  unloadPerFrame: 2,
};

export function validateProceduralRoadConfig(config: ProceduralRoadConfig): void {
  if (!Number.isFinite(config.seed)) throw new Error('seed must be finite');
  if (!Number.isInteger(config.maxSegments) || config.maxSegments < 1) {
    throw new Error('maxSegments must be a positive integer');
  }
  if (!Number.isFinite(config.roadWidth) || config.roadWidth <= 0) {
    throw new Error('roadWidth must be positive');
  }
  if (
    !Number.isFinite(config.segmentLengthMin) ||
    !Number.isFinite(config.segmentLengthMax) ||
    config.segmentLengthMin <= 0 ||
    config.segmentLengthMax < config.segmentLengthMin
  ) {
    throw new Error('segmentLengthMin/Max must be positive and ordered');
  }
  if (
    !Number.isFinite(config.curveProbability) ||
    config.curveProbability < 0 ||
    config.curveProbability > 1
  ) {
    throw new Error('curveProbability must be within [0, 1]');
  }
  if (
    !Number.isFinite(config.junctionProbability) ||
    config.junctionProbability < 0 ||
    config.junctionProbability > 1
  ) {
    throw new Error('junctionProbability must be within [0, 1]');
  }
  if (
    !Number.isFinite(config.curveAngleMin) ||
    !Number.isFinite(config.curveAngleMax) ||
    config.curveAngleMin <= 0 ||
    config.curveAngleMax < config.curveAngleMin
  ) {
    throw new Error('curveAngleMin/Max must be positive and ordered');
  }
  if (!Number.isFinite(config.curveRadiusMin) || config.curveRadiusMin <= 0) {
    throw new Error('curveRadiusMin must be positive');
  }
  if (!Number.isFinite(config.junctionBranchLength) || config.junctionBranchLength <= 0) {
    throw new Error('junctionBranchLength must be positive');
  }
}

export function validateStreamingConfig(config: StreamingConfig): void {
  if (!Number.isFinite(config.tileSize) || config.tileSize <= 0) {
    throw new Error('tileSize must be positive');
  }
  if (!Number.isFinite(config.renderRadius) || config.renderRadius <= 0) {
    throw new Error('renderRadius must be positive');
  }
  if (!Number.isFinite(config.physicsRadius) || config.physicsRadius <= 0) {
    throw new Error('physicsRadius must be positive');
  }
  if (!Number.isInteger(config.loadPerFrame) || config.loadPerFrame < 1) {
    throw new Error('loadPerFrame must be a positive integer');
  }
  if (!Number.isInteger(config.unloadPerFrame) || config.unloadPerFrame < 1) {
    throw new Error('unloadPerFrame must be a positive integer');
  }
}
