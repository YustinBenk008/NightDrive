/**
 * Legacy static road network layout retained for unit-test compatibility.
 * Production road generation and tile streaming now live in `src/road/`.
 *
 * A segment is a straight strip centered at (x, z) whose `length` runs along
 * the given `axis`. Width is the cross-strip extent. Segments may intersect;
 * each one is rendered and collided independently.
 */

export interface RoadSegment {
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly length: number;
  /** The axis the strip's length runs along. */
  readonly axis: 'x' | 'z';
}

export const ROAD_THICKNESS = 0.15;

export const defaultRoadNetwork: readonly RoadSegment[] = [
  // Main drag along z.
  { x: 0, z: 0, width: 8, length: 500, axis: 'z' },
  // Cross streets across the drag.
  { x: 0, z: -120, width: 8, length: 200, axis: 'x' },
  { x: 0, z: 0, width: 8, length: 200, axis: 'x' },
  { x: 0, z: 120, width: 8, length: 200, axis: 'x' },
  // Parallel side roads.
  { x: -60, z: 0, width: 8, length: 200, axis: 'z' },
  { x: 60, z: 0, width: 8, length: 200, axis: 'z' },
];

/** Half extents of the physics cuboid for a segment (matches the visual box). */
export function roadHalfExtents(segment: RoadSegment): { x: number; y: number; z: number } {
  const halfWidth = segment.width / 2;
  const halfLength = segment.length / 2;
  const halfY = ROAD_THICKNESS / 2;
  return segment.axis === 'z'
    ? { x: halfWidth, y: halfY, z: halfLength }
    : { x: halfLength, y: halfY, z: halfWidth };
}
