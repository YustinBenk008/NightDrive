use bevy::prelude::Vec3;
use std::collections::VecDeque;

use crate::config::ProceduralRoadConfig;
use crate::road::math::{
    compute_arc_length, compute_bounds, compute_tangent, RoadSegment, RoadSegmentType,
};

#[derive(Debug, Clone)]
pub struct RoadNetwork {
    pub seed: u32,
    pub origin_id: u32,
    pub segments: Vec<RoadSegment>,
}

/// Deterministic Mulberry32 PRNG so identical seeds generate bit-for-bit
/// identical road networks across Linux machines.
pub struct SeededRng {
    state: u32,
}

impl SeededRng {
    pub fn new(seed: u32) -> Self {
        Self { state: seed }
    }

    pub fn next_f32(&mut self) -> f32 {
        self.state = self.state.wrapping_add(0x6D2B_79F5);
        let mut t = (self.state ^ (self.state >> 15)).wrapping_mul(1 | self.state);
        t = (t.wrapping_add((t ^ (t >> 7)).wrapping_mul(61 | t))) ^ t;
        ((t ^ (t >> 14)) as f32) / 4_294_967_296.0
    }

    pub fn range(&mut self, min: f32, max: f32) -> f32 {
        min + (max - min) * self.next_f32()
    }
}

fn rotate_xz(v: Vec3, angle_rad: f32) -> Vec3 {
    let c = angle_rad.cos();
    let s = angle_rad.sin();
    // Right-handed +Y rotation: positive angle turns left (-Z -> -X).
    Vec3::new(v.x * c + v.z * s, 0.0, -v.x * s + v.z * c)
        .try_normalize()
        .unwrap_or(Vec3::NEG_Z)
}

fn make_straight(
    id: u32,
    segment_type: RoadSegmentType,
    start: Vec3,
    tangent: Vec3,
    length: f32,
    width: f32,
) -> RoadSegment {
    let dir = tangent.try_normalize().unwrap_or(Vec3::NEG_Z);
    let end = start + dir * length;
    let control_points = vec![start, end];
    let bounds = compute_bounds(&control_points, width);
    RoadSegment {
        id,
        segment_type,
        control_points,
        start_point: start,
        end_point: end,
        start_tangent: dir,
        end_tangent: dir,
        width,
        length,
        bounds,
        dashed_centerline: segment_type != RoadSegmentType::Junction,
    }
}

fn make_curve(
    id: u32,
    start: Vec3,
    start_tangent: Vec3,
    turn_angle_rad: f32,
    approx_length: f32,
    width: f32,
) -> RoadSegment {
    let t0 = start_tangent.try_normalize().unwrap_or(Vec3::NEG_Z);
    let t1 = rotate_xz(t0, turn_angle_rad);
    let mid_dir = rotate_xz(t0, turn_angle_rad * 0.5);
    let end = start + mid_dir * approx_length;
    let handle = approx_length * 0.36;
    let p1 = start + t0 * handle;
    let p2 = end - t1 * handle;
    let control_points = vec![start, p1, p2, end];
    let length = compute_arc_length(&control_points, 24);
    let bounds = compute_bounds(&control_points, width);
    RoadSegment {
        id,
        segment_type: RoadSegmentType::Curve,
        start_tangent: compute_tangent(&control_points, 0.0),
        end_tangent: compute_tangent(&control_points, 1.0),
        control_points,
        start_point: start,
        end_point: end,
        width,
        length,
        bounds,
        dashed_centerline: true,
    }
}

struct Frontier {
    position: Vec3,
    tangent: Vec3,
    prev_type: RoadSegmentType,
}

/// Generates a deterministic midnight highway network starting with a clean
/// straight origin runway along `-Z` through the vehicle spawn point `(0, 0, 5)`.
pub fn generate_road_network(config: &ProceduralRoadConfig) -> RoadNetwork {
    let mut rng = SeededRng::new(config.seed);
    let mut segments: Vec<RoadSegment> = Vec::with_capacity(config.max_segments);
    let mut frontier: VecDeque<Frontier> = VecDeque::new();

    // Origin runway spans z = +45 -> z = -135 along -Z so vehicle spawn at z = +5
    // has 40m behind and 140m of straight midnight road ahead.
    let origin = make_straight(
        0,
        RoadSegmentType::Straight,
        Vec3::new(0.0, 0.0, 45.0),
        Vec3::NEG_Z,
        180.0,
        config.road_width,
    );
    frontier.push_back(Frontier {
        position: origin.end_point,
        tangent: origin.end_tangent,
        prev_type: RoadSegmentType::Straight,
    });
    segments.push(origin);

    let mut next_id = 1u32;
    let mut attempts = 0usize;
    let max_attempts = config.max_segments.saturating_mul(6);

    while segments.len() < config.max_segments && attempts < max_attempts {
        attempts += 1;
        let Some(node) = frontier.pop_front() else {
            break;
        };

        let roll = rng.next_f32();
        let seg = if node.prev_type != RoadSegmentType::Junction
            && segments.len() > 2
            && roll < config.junction_probability
        {
            make_straight(
                next_id,
                RoadSegmentType::Junction,
                node.position,
                node.tangent,
                26.0,
                config.road_width,
            )
        } else if roll < config.junction_probability + config.curve_probability {
            let sign = if rng.next_f32() < 0.5 { -1.0 } else { 1.0 };
            let angle = sign * rng.range(config.curve_angle_min, config.curve_angle_max);
            let len = rng.range(config.segment_length_min, config.segment_length_max);
            make_curve(
                next_id,
                node.position,
                node.tangent,
                angle,
                len,
                config.road_width,
            )
        } else {
            let len = rng.range(config.segment_length_min, config.segment_length_max);
            make_straight(
                next_id,
                RoadSegmentType::Straight,
                node.position,
                node.tangent,
                len,
                config.road_width,
            )
        };

        // Light self-overlap guard against distant earlier segments.
        let end_too_close =
            segments.iter().rev().skip(2).any(|existing| {
                existing.end_point.distance(seg.end_point) < config.road_width * 2.5
            });
        if end_too_close {
            continue;
        }

        let end_pos = seg.end_point;
        let end_tan = seg.end_tangent;
        let seg_type = seg.segment_type;
        segments.push(seg);
        next_id += 1;

        frontier.push_back(Frontier {
            position: end_pos,
            tangent: end_tan,
            prev_type: seg_type,
        });

        if seg_type == RoadSegmentType::Junction && segments.len() < config.max_segments {
            let side = if rng.next_f32() < 0.5 {
                std::f32::consts::FRAC_PI_2
            } else {
                -std::f32::consts::FRAC_PI_2
            };
            let branch_tan = rotate_xz(end_tan, side);
            let branch = make_straight(
                next_id,
                RoadSegmentType::Straight,
                end_pos,
                branch_tan,
                config.junction_branch_length,
                config.road_width,
            );
            frontier.push_back(Frontier {
                position: branch.end_point,
                tangent: branch.end_tangent,
                prev_type: RoadSegmentType::Straight,
            });
            segments.push(branch);
            next_id += 1;
        }
    }

    RoadNetwork {
        seed: config.seed,
        origin_id: 0,
        segments,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generates_deterministically_for_identical_seed() {
        let cfg = ProceduralRoadConfig {
            seed: 1337,
            max_segments: 40,
            ..Default::default()
        };
        let a = generate_road_network(&cfg);
        let b = generate_road_network(&cfg);
        assert_eq!(a.segments.len(), b.segments.len());
        assert!(a.segments.len() >= 15);
        for (sa, sb) in a.segments.iter().zip(b.segments.iter()) {
            assert_eq!(sa.id, sb.id);
            assert_eq!(sa.segment_type, sb.segment_type);
            assert!((sa.end_point - sb.end_point).length() < 1e-5);
        }
    }

    #[test]
    fn origin_segment_covers_spawn_and_points_along_neg_z() {
        let net = generate_road_network(&ProceduralRoadConfig::default());
        let origin = &net.segments[0];
        assert_eq!(origin.segment_type, RoadSegmentType::Straight);
        assert!((origin.start_tangent - Vec3::NEG_Z).length() < 1e-5);
        assert!(origin.bounds.min_z < -100.0 && origin.bounds.max_z > 20.0);
    }
}
