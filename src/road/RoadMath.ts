import type { Quat, Vec3 } from '@/vehicle/VehicleMath';
import { clamp } from '@/vehicle/VehicleMath';
import type { RoadNetworkBounds, RoadSegment } from './RoadSegment';

const DEFAULT_FORWARD: Vec3 = { x: 0, y: 0, z: 1 };

function normalizeVec3(v: Vec3, fallback: Vec3 = DEFAULT_FORWARD): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z);
  if (len < 1e-8) return { ...fallback };
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

/**
 * Evaluates a Bézier curve of arbitrary degree (linear, quadratic, cubic)
 * using iterative de Casteljau's algorithm.
 */
export function sampleBezier(controlPoints: readonly Vec3[], t: number): Vec3 {
  if (controlPoints.length === 0) return { x: 0, y: 0, z: 0 };
  if (controlPoints.length === 1) return { ...controlPoints[0]! };

  const u = clamp(t, 0, 1);
  if (u === 0) return { ...controlPoints[0]! };
  if (u === 1) return { ...controlPoints[controlPoints.length - 1]! };

  // Iterative de Casteljau avoids recursive call overhead.
  const pts: Array<{ x: number; y: number; z: number }> = controlPoints.map((p) => ({
    x: p.x,
    y: p.y,
    z: p.z,
  }));
  for (let level = pts.length - 1; level > 0; level--) {
    for (let i = 0; i < level; i++) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      a.x += (b.x - a.x) * u;
      a.y += (b.y - a.y) * u;
      a.z += (b.z - a.z) * u;
    }
  }
  return { x: pts[0]!.x, y: pts[0]!.y, z: pts[0]!.z };
}

/**
 * Computes the unit tangent vector of a Bézier curve at parameter `t` in [0, 1].
 */
export function computeTangent(controlPoints: readonly Vec3[], t: number): Vec3 {
  const n = controlPoints.length;
  if (n < 2) return { ...DEFAULT_FORWARD };

  const u = clamp(t, 0, 1);

  if (n === 2) {
    const p0 = controlPoints[0]!;
    const p1 = controlPoints[1]!;
    return normalizeVec3({ x: p1.x - p0.x, y: p1.y - p0.y, z: p1.z - p0.z });
  }

  if (n === 4) {
    const p0 = controlPoints[0]!;
    const p1 = controlPoints[1]!;
    const p2 = controlPoints[2]!;
    const p3 = controlPoints[3]!;
    const inv = 1 - u;
    const dx =
      3 * inv * inv * (p1.x - p0.x) + 6 * inv * u * (p2.x - p1.x) + 3 * u * u * (p3.x - p2.x);
    const dy =
      3 * inv * inv * (p1.y - p0.y) + 6 * inv * u * (p2.y - p1.y) + 3 * u * u * (p3.y - p2.y);
    const dz =
      3 * inv * inv * (p1.z - p0.z) + 6 * inv * u * (p2.z - p1.z) + 3 * u * u * (p3.z - p2.z);
    if (Math.hypot(dx, dy, dz) > 1e-8) {
      return normalizeVec3({ x: dx, y: dy, z: dz });
    }
  }

  // General fallback via finite difference on the curve.
  const eps = 1e-4;
  const t0 = clamp(u - eps, 0, 1);
  const t1 = clamp(u + eps, 0, 1);
  const a = sampleBezier(controlPoints, t0);
  const b = sampleBezier(controlPoints, t1);
  return normalizeVec3({ x: b.x - a.x, y: b.y - a.y, z: b.z - a.z });
}

export function startTangent(controlPoints: readonly Vec3[]): Vec3 {
  return computeTangent(controlPoints, 0);
}

export function endTangent(controlPoints: readonly Vec3[]): Vec3 {
  return computeTangent(controlPoints, 1);
}

/**
 * Estimates the arc length of a Bézier curve by summing chord lengths across
 * `steps` uniform parameter intervals.
 */
export function computeArcLength(controlPoints: readonly Vec3[], steps = 32): number {
  if (controlPoints.length < 2) return 0;
  if (controlPoints.length === 2) {
    const a = controlPoints[0]!;
    const b = controlPoints[1]!;
    return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  }

  const count = Math.max(1, Math.floor(steps));
  let length = 0;
  let prev = controlPoints[0]!;
  for (let i = 1; i <= count; i++) {
    const next = sampleBezier(controlPoints, i / count);
    length += Math.hypot(next.x - prev.x, next.y - prev.y, next.z - prev.z);
    prev = next;
  }
  return length;
}

/**
 * Returns the horizontal right-hand normal in XZ for a given forward tangent
 * in Babylon's left-handed coordinate system (+Z forward, +Y up, +X right).
 */
export function computeRightNormalXZ(tangent: Vec3): Vec3 {
  const len = Math.hypot(tangent.x, tangent.z);
  if (len < 1e-8) return { x: 1, y: 0, z: 0 };
  return { x: tangent.z / len, y: 0, z: -tangent.x / len };
}

/**
 * Converts a horizontal forward tangent vector into a Y-axis rotation
 * quaternion aligned with the +Z world forward convention.
 */
export function tangentToYawQuaternion(tangent: Vec3): Quat {
  const yaw = Math.atan2(tangent.x, tangent.z);
  const half = yaw * 0.5;
  return { x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) };
}

/**
 * Samples `steps + 1` points uniformly in parameter space along a segment.
 */
export function sampleSegmentCenterline(segment: RoadSegment, steps: number): Vec3[] {
  const count = Math.max(1, Math.floor(steps));
  const points: Vec3[] = [];
  for (let i = 0; i <= count; i++) {
    points.push(sampleBezier(segment.controlPoints, i / count));
  }
  return points;
}

/**
 * Computes a conservative XZ bounding box covering a road segment's full width.
 */
export function computeSegmentBounds(segment: RoadSegment): RoadNetworkBounds {
  const halfWidth = segment.width / 2;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const p of segment.controlPoints) {
    if (p.x - halfWidth < minX) minX = p.x - halfWidth;
    if (p.x + halfWidth > maxX) maxX = p.x + halfWidth;
    if (p.z - halfWidth < minZ) minZ = p.z - halfWidth;
    if (p.z + halfWidth > maxZ) maxZ = p.z + halfWidth;
  }

  return { minX, maxX, minZ, maxZ };
}

function pointToLineSegmentDistSqXZ(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  if (lenSq < 1e-10) {
    const dx = px - ax;
    const dz = pz - az;
    return dx * dx + dz * dz;
  }
  const t = clamp(((px - ax) * abx + (pz - az) * abz) / lenSq, 0, 1);
  const cx = ax + abx * t;
  const cz = az + abz * t;
  const dx = px - cx;
  const dz = pz - cz;
  return dx * dx + dz * dz;
}

/**
 * Computes the approximate shortest XZ distance from `(x, z)` to a segment's
 * centerline. Exact for straight/junction segments; piecewise-linear for curves.
 */
export function distanceToSegmentXZ(
  x: number,
  z: number,
  segment: RoadSegment,
  samples = 12,
): number {
  if (segment.controlPoints.length === 2) {
    const a = segment.controlPoints[0]!;
    const b = segment.controlPoints[1]!;
    return Math.sqrt(pointToLineSegmentDistSqXZ(x, z, a.x, a.z, b.x, b.z));
  }

  const steps = Math.max(2, Math.floor(samples));
  let bestSq = Infinity;
  let prev = segment.controlPoints[0]!;
  for (let i = 1; i <= steps; i++) {
    const next = sampleBezier(segment.controlPoints, i / steps);
    const dSq = pointToLineSegmentDistSqXZ(x, z, prev.x, prev.z, next.x, next.z);
    if (dSq < bestSq) bestSq = dSq;
    prev = next;
  }
  return Math.sqrt(bestSq);
}

/**
 * Returns true if `(x, z)` lies within `segment.width / 2 + margin` of any
 * road segment in `segments`.
 */
export function isOnRoad(
  x: number,
  z: number,
  segments: Iterable<RoadSegment>,
  margin = 0,
): boolean {
  for (const segment of segments) {
    const bounds = computeSegmentBounds(segment);
    if (
      x < bounds.minX - margin ||
      x > bounds.maxX + margin ||
      z < bounds.minZ - margin ||
      z > bounds.maxZ + margin
    ) {
      continue;
    }
    const threshold = segment.width / 2 + margin;
    if (distanceToSegmentXZ(x, z, segment) < threshold) {
      return true;
    }
  }
  return false;
}
