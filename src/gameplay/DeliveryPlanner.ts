import type { RoadNetwork, RoadSegment, Vec3 } from '@/road';
import { sampleBezier } from '@/road';

export interface DeliveryTarget {
  readonly id: number;
  readonly segmentId: number;
  readonly position: Vec3;
  readonly label: string;
  readonly distanceFromOrigin: number;
}

const LANDMARK_NAMES: readonly string[] = [
  'Parador del Km 4',
  'Cruce del Pinar',
  'Subestación Norte',
  'Mirador de la Niebla',
  'Buzón de la Curva',
  'Antena del Bosque',
  'Caseta Abandonada',
  'Puente Viejo',
  'Estación de Servicio',
  'Desvío del Barranco',
];

function segmentWaypoint(segment: RoadSegment): Vec3 {
  return sampleBezier(segment.controlPoints, 0.5);
}

function distXZ(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/**
 * Pure deterministic waypoint selector over a {@link RoadNetwork}.
 *
 * Prefers unvisited segments whose midpoint sits within `[minDist, maxDist]`
 * of the player's current position, choosing the closest to the ideal
 * midpoint distance so deliveries feel brisk and reachable. Falls back
 * gracefully on small networks.
 */
export function selectNextDeliveryTarget(options: {
  readonly network: RoadNetwork;
  readonly fromPosition: Vec3;
  readonly visitedSegmentIds: ReadonlySet<number>;
  readonly deliveryNumber: number;
  readonly minDistanceMeters: number;
  readonly maxDistanceMeters: number;
}): DeliveryTarget | null {
  const {
    network,
    fromPosition,
    visitedSegmentIds,
    deliveryNumber,
    minDistanceMeters,
    maxDistanceMeters,
  } = options;

  const segments = Array.from(network.segments.values());
  if (segments.length === 0) return null;

  const idealDist = (minDistanceMeters + maxDistanceMeters) * 0.5;

  const pickBest = (
    candidates: readonly RoadSegment[],
    requireBand: boolean,
  ): { segment: RoadSegment; pos: Vec3; dist: number } | null => {
    let best: { segment: RoadSegment; pos: Vec3; dist: number; score: number } | null = null;
    for (const seg of candidates) {
      const pos = segmentWaypoint(seg);
      const dist = distXZ(fromPosition, pos);
      if (requireBand && (dist < minDistanceMeters || dist > maxDistanceMeters)) {
        continue;
      }
      const score = requireBand ? Math.abs(dist - idealDist) : -dist;
      if (!best || score < best.score) {
        best = { segment: seg, pos, dist, score };
      }
    }
    return best;
  };

  const unvisited = segments.filter((s) => !visitedSegmentIds.has(s.id));
  const chosen =
    pickBest(unvisited, true) ??
    pickBest(segments, true) ??
    pickBest(unvisited, false) ??
    pickBest(segments, false);

  if (!chosen) return null;

  const label = LANDMARK_NAMES[(deliveryNumber - 1) % LANDMARK_NAMES.length] ?? 'Punto de entrega';
  return {
    id: deliveryNumber,
    segmentId: chosen.segment.id,
    position: chosen.pos,
    label,
    distanceFromOrigin: chosen.dist,
  };
}
