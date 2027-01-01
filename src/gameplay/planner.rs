use bevy::prelude::Vec3;
use std::collections::HashSet;

use crate::road::{sample_bezier, RoadNetwork, RoadSegment};

#[derive(Debug, Clone)]
pub struct DeliveryTarget {
    pub id: u32,
    pub segment_id: u32,
    pub position: Vec3,
    pub label: &'static str,
    pub distance_from_origin: f32,
}

const LANDMARK_NAMES: &[&str] = &[
    "Parador del Km 4",
    "Cruce del Pinar",
    "Subestacion Norte",
    "Mirador de la Niebla",
    "Buzon de la Curva",
    "Antena del Bosque",
    "Caseta Abandonada",
    "Puente Viejo",
    "Estacion de Servicio",
    "Desvio del Barranco",
];

fn dist_xz(a: Vec3, b: Vec3) -> f32 {
    (a.x - b.x).hypot(a.z - b.z)
}

/// Deterministic waypoint selector over a procedural [`RoadNetwork`].
pub fn select_next_delivery_target(
    network: &RoadNetwork,
    from_position: Vec3,
    visited: &HashSet<u32>,
    delivery_number: u32,
    min_distance: f32,
    max_distance: f32,
) -> Option<DeliveryTarget> {
    if network.segments.is_empty() {
        return None;
    }

    let ideal = (min_distance + max_distance) * 0.5;
    let pick_best = |candidates: &[&RoadSegment], require_band: bool| -> Option<(u32, Vec3, f32)> {
        let mut best: Option<(u32, Vec3, f32, f32)> = None;
        for seg in candidates {
            let pos = sample_bezier(&seg.control_points, 0.5);
            let dist = dist_xz(from_position, pos);
            if require_band && (dist < min_distance || dist > max_distance) {
                continue;
            }
            let score = if require_band {
                (dist - ideal).abs()
            } else {
                -dist
            };
            if best.is_none_or(|b| score < b.3) {
                best = Some((seg.id, pos, dist, score));
            }
        }
        best.map(|(id, pos, dist, _)| (id, pos, dist))
    };

    let all: Vec<&RoadSegment> = network.segments.iter().collect();
    let unvisited: Vec<&RoadSegment> = network
        .segments
        .iter()
        .filter(|s| !visited.contains(&s.id))
        .collect();

    let (segment_id, position, distance_from_origin) = pick_best(&unvisited, true)
        .or_else(|| pick_best(&all, true))
        .or_else(|| pick_best(&unvisited, false))
        .or_else(|| pick_best(&all, false))?;

    let idx = (delivery_number.saturating_sub(1) as usize) % LANDMARK_NAMES.len();
    Some(DeliveryTarget {
        id: delivery_number,
        segment_id,
        position,
        label: LANDMARK_NAMES[idx],
        distance_from_origin,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::ProceduralRoadConfig;
    use crate::road::generate_road_network;

    #[test]
    fn selects_unvisited_segment_within_distance_band() {
        let net = generate_road_network(&ProceduralRoadConfig {
            seed: 42,
            max_segments: 45,
            ..Default::default()
        });
        let mut visited = HashSet::new();
        visited.insert(net.origin_id);

        let t1 =
            select_next_delivery_target(&net, Vec3::new(0.0, 0.0, 5.0), &visited, 1, 140.0, 420.0)
                .expect("should find delivery target");
        assert_ne!(t1.segment_id, net.origin_id);
        assert!(t1.distance_from_origin >= 140.0 && t1.distance_from_origin <= 420.0);

        visited.insert(t1.segment_id);
        let t2 =
            select_next_delivery_target(&net, Vec3::new(0.0, 0.0, 5.0), &visited, 2, 140.0, 420.0)
                .expect("should find second target");
        assert_ne!(t2.segment_id, t1.segment_id);
        assert_ne!(t2.label, t1.label);
    }
}
