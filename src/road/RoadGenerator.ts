import type { Vec3 } from '@/vehicle/VehicleMath';
import {
  computeArcLength,
  computeRightNormalXZ,
  computeSegmentBounds,
  endTangent,
  startTangent,
} from './RoadMath';
import type {
  ProceduralRoadConfig,
  RoadNetwork,
  RoadNetworkBounds,
  RoadSegment,
  RoadSegmentType,
} from './RoadSegment';
import { defaultProceduralRoadConfig, validateProceduralRoadConfig } from './RoadSegment';

interface FrontierNode {
  readonly position: Vec3;
  readonly tangent: Vec3;
  readonly prevType: RoadSegmentType;
  readonly parentId: number;
}

/**
 * Deterministic PRNG (Mulberry32) so identical seeds produce bit-for-bit
 * identical road networks across runs and platforms.
 */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function lerp(min: number, max: number, t: number): number {
  return min + (max - min) * t;
}

function rotateXZ(v: Vec3, angleRad: number): Vec3 {
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  // Left-handed +Y rotation: positive angle turns right (+Z -> +X).
  return {
    x: v.x * c + v.z * s,
    y: 0,
    z: -v.x * s + v.z * c,
  };
}

function buildStraightSegment(
  id: number,
  type: 'straight' | 'junction',
  start: Vec3,
  tangent: Vec3,
  length: number,
  width: number,
): RoadSegment {
  const end: Vec3 = {
    x: start.x + tangent.x * length,
    y: start.y,
    z: start.z + tangent.z * length,
  };
  const controlPoints: readonly Vec3[] = [start, end];
  return {
    id,
    type,
    controlPoints,
    width,
    length: computeArcLength(controlPoints),
    startPoint: start,
    endPoint: end,
    startTangent: startTangent(controlPoints),
    endTangent: endTangent(controlPoints),
    markingMode: type === 'junction' ? 'none' : 'centerline_dashed',
    surface: 'asphalt',
  };
}

/**
 * Builds a C1-continuous circular-arc cubic Bézier curve turning by `signedAngle`
 * radians (positive = right, negative = left) with radius `radius`.
 */
function buildCurveSegment(
  id: number,
  start: Vec3,
  tangent: Vec3,
  signedAngle: number,
  radius: number,
  width: number,
): RoadSegment {
  const turnSign = signedAngle >= 0 ? 1 : -1;
  const absAngle = Math.abs(signedAngle);
  const right = computeRightNormalXZ(tangent);

  // Arc center lies `radius` away along +right (right turn) or -right (left turn).
  const cx = start.x + right.x * turnSign * radius;
  const cz = start.z + right.z * turnSign * radius;

  // Vector from center to start point, rotated by `signedAngle` gives the end point.
  const fromCenterStart: Vec3 = { x: start.x - cx, y: 0, z: start.z - cz };
  const fromCenterEnd = rotateXZ(fromCenterStart, signedAngle);
  const end: Vec3 = { x: cx + fromCenterEnd.x, y: start.y, z: cz + fromCenterEnd.z };

  const exitTangent = rotateXZ(tangent, signedAngle);
  // Standard cubic Bézier circular-arc handle length: (4/3) * tan(theta / 4) * R.
  const handleLength = (4 / 3) * Math.tan(absAngle / 4) * radius;

  const p1: Vec3 = {
    x: start.x + tangent.x * handleLength,
    y: start.y,
    z: start.z + tangent.z * handleLength,
  };
  const p2: Vec3 = {
    x: end.x - exitTangent.x * handleLength,
    y: end.y,
    z: end.z - exitTangent.z * handleLength,
  };

  const controlPoints: readonly Vec3[] = [start, p1, p2, end];
  return {
    id,
    type: 'curve',
    controlPoints,
    width,
    length: computeArcLength(controlPoints, 32),
    startPoint: start,
    endPoint: end,
    startTangent: startTangent(controlPoints),
    endTangent: endTangent(controlPoints),
    markingMode: 'centerline_dashed',
    surface: 'asphalt',
  };
}

function mergeBounds(a: RoadNetworkBounds, b: RoadNetworkBounds): RoadNetworkBounds {
  return {
    minX: Math.min(a.minX, b.minX),
    maxX: Math.max(a.maxX, b.maxX),
    minZ: Math.min(a.minZ, b.minZ),
    maxZ: Math.max(a.maxZ, b.maxZ),
  };
}

/**
 * Generates a deterministic, unbounded-style procedural road network starting
 * from a straight origin runway along +Z covering the default vehicle spawn
 * `(0, *, -5)`.
 */
export function generateRoadNetwork(
  config: ProceduralRoadConfig = defaultProceduralRoadConfig,
): RoadNetwork {
  validateProceduralRoadConfig(config);

  const rng = createSeededRng(config.seed);
  const segments = new Map<number, RoadSegment>();
  const generationOrder: number[] = [];
  const frontier: FrontierNode[] = [];
  let nextId = 0;

  // Origin runway: starts behind spawn (z = -25) so the vehicle spawns on
  // asphalt facing +Z with clean road behind and ahead.
  const originLength = lerp(config.segmentLengthMin, config.segmentLengthMax, rng());
  const origin = buildStraightSegment(
    nextId++,
    'straight',
    { x: 0, y: 0, z: -25 },
    { x: 0, y: 0, z: 1 },
    originLength,
    config.roadWidth,
  );
  segments.set(origin.id, origin);
  generationOrder.push(origin.id);
  let bounds = computeSegmentBounds(origin);

  frontier.push({
    position: origin.endPoint,
    tangent: origin.endTangent,
    prevType: origin.type,
    parentId: origin.id,
  });

  const addSegment = (seg: RoadSegment): void => {
    segments.set(seg.id, seg);
    generationOrder.push(seg.id);
    bounds = mergeBounds(bounds, computeSegmentBounds(seg));
  };

  // Keep a small cap on concurrent branches so the main highway still reaches
  // deep distances instead of spending all segments in a tight tree near origin.
  const MAX_ACTIVE_FRONTIER = 4;

  while (segments.size < config.maxSegments && frontier.length > 0) {
    const node = frontier.shift()!;
    const roll = rng();

    const canJunction =
      node.prevType !== 'junction' &&
      frontier.length < MAX_ACTIVE_FRONTIER &&
      segments.size + 2 <= config.maxSegments;

    if (roll < config.curveProbability) {
      const turnSign = rng() < 0.5 ? -1 : 1;
      const angle = lerp(config.curveAngleMin, config.curveAngleMax, rng());
      const radius = Math.max(
        config.curveRadiusMin,
        lerp(config.segmentLengthMin, config.segmentLengthMax, rng()) / Math.max(angle, 0.25),
      );
      const curve = buildCurveSegment(
        nextId++,
        node.position,
        node.tangent,
        turnSign * angle,
        radius,
        config.roadWidth,
      );
      addSegment(curve);
      frontier.push({
        position: curve.endPoint,
        tangent: curve.endTangent,
        prevType: 'curve',
        parentId: curve.id,
      });
    } else if (canJunction && roll < config.curveProbability + config.junctionProbability) {
      const trunk = buildStraightSegment(
        nextId++,
        'junction',
        node.position,
        node.tangent,
        config.junctionBranchLength,
        config.roadWidth,
      );
      addSegment(trunk);
      frontier.push({
        position: trunk.endPoint,
        tangent: trunk.endTangent,
        prevType: 'junction',
        parentId: trunk.id,
      });

      // Spawn a perpendicular branch arm from the midpoint of the junction.
      const branchSign = rng() < 0.5 ? -1 : 1;
      const branchTangent = rotateXZ(node.tangent, branchSign * (Math.PI / 2));
      const midpoint: Vec3 = {
        x: (trunk.startPoint.x + trunk.endPoint.x) * 0.5,
        y: trunk.startPoint.y,
        z: (trunk.startPoint.z + trunk.endPoint.z) * 0.5,
      };
      const branchStart: Vec3 = {
        x: midpoint.x + branchTangent.x * (config.roadWidth * 0.5),
        y: midpoint.y,
        z: midpoint.z + branchTangent.z * (config.roadWidth * 0.5),
      };
      const branch = buildStraightSegment(
        nextId++,
        'straight',
        branchStart,
        branchTangent,
        config.junctionBranchLength,
        config.roadWidth,
      );
      addSegment(branch);
      frontier.push({
        position: branch.endPoint,
        tangent: branch.endTangent,
        prevType: 'straight',
        parentId: branch.id,
      });
    } else {
      const length = lerp(config.segmentLengthMin, config.segmentLengthMax, rng());
      const straight = buildStraightSegment(
        nextId++,
        'straight',
        node.position,
        node.tangent,
        length,
        config.roadWidth,
      );
      addSegment(straight);
      frontier.push({
        position: straight.endPoint,
        tangent: straight.endTangent,
        prevType: 'straight',
        parentId: straight.id,
      });
    }
  }

  return {
    seed: config.seed,
    segments,
    generationOrder,
    originId: origin.id,
    bounds,
  };
}
