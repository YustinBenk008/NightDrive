use bevy::prelude::{Quat, Vec3};

pub const ROAD_THICKNESS: f32 = 0.15;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RoadSegmentType {
    Straight,
    Curve,
    Junction,
}

#[derive(Debug, Clone, Copy)]
pub struct RoadBounds {
    pub min_x: f32,
    pub max_x: f32,
    pub min_z: f32,
    pub max_z: f32,
}

#[derive(Debug, Clone)]
pub struct RoadSegment {
    pub id: u32,
    pub segment_type: RoadSegmentType,
    pub control_points: Vec<Vec3>,
    pub start_point: Vec3,
    pub end_point: Vec3,
    pub start_tangent: Vec3,
    pub end_tangent: Vec3,
    pub width: f32,
    pub length: f32,
    pub bounds: RoadBounds,
    pub dashed_centerline: bool,
}

/// Evaluates a Bézier curve of arbitrary degree via iterative de Casteljau.
pub fn sample_bezier(control_points: &[Vec3], t: f32) -> Vec3 {
    if control_points.is_empty() {
        return Vec3::ZERO;
    }
    if control_points.len() == 1 {
        return control_points[0];
    }
    let u = t.clamp(0.0, 1.0);
    if u == 0.0 {
        return control_points[0];
    }
    if u == 1.0 {
        return *control_points.last().unwrap();
    }
    let mut pts = control_points.to_vec();
    for level in (1..pts.len()).rev() {
        for i in 0..level {
            pts[i] = pts[i].lerp(pts[i + 1], u);
        }
    }
    pts[0]
}

/// Unit tangent vector along a Bézier curve at parameter `t` in `[0, 1]`.
pub fn compute_tangent(control_points: &[Vec3], t: f32) -> Vec3 {
    let n = control_points.len();
    if n < 2 {
        return Vec3::NEG_Z;
    }
    let u = t.clamp(0.0, 1.0);
    if n == 2 {
        return (control_points[1] - control_points[0])
            .try_normalize()
            .unwrap_or(Vec3::NEG_Z);
    }
    if n == 4 {
        let p0 = control_points[0];
        let p1 = control_points[1];
        let p2 = control_points[2];
        let p3 = control_points[3];
        let inv = 1.0 - u;
        let d =
            (p1 - p0) * (3.0 * inv * inv) + (p2 - p1) * (6.0 * inv * u) + (p3 - p2) * (3.0 * u * u);
        if let Some(norm) = d.try_normalize() {
            return norm;
        }
    }
    let eps = 1e-4;
    let a = sample_bezier(control_points, (u - eps).max(0.0));
    let b = sample_bezier(control_points, (u + eps).min(1.0));
    (b - a).try_normalize().unwrap_or(Vec3::NEG_Z)
}

/// Estimates Bézier arc length by summing chord lengths across `steps` intervals.
pub fn compute_arc_length(control_points: &[Vec3], steps: usize) -> f32 {
    if control_points.len() < 2 {
        return 0.0;
    }
    if control_points.len() == 2 {
        return control_points[0].distance(control_points[1]);
    }
    let count = steps.max(2);
    let mut len = 0.0;
    let mut prev = control_points[0];
    for i in 1..=count {
        let next = sample_bezier(control_points, i as f32 / count as f32);
        len += prev.distance(next);
        prev = next;
    }
    len
}

/// Right-hand horizontal normal in XZ for right-handed Y-up Bevy/Rapier space
/// (`-Z` forward -> `+X` right).
pub fn right_normal_xz(tangent: Vec3) -> Vec3 {
    let len = tangent.x.hypot(tangent.z);
    if len < 1e-6 {
        return Vec3::X;
    }
    Vec3::new(-tangent.z / len, 0.0, tangent.x / len)
}

/// Y-axis rotation quaternion aligning local `-Z` forward with `tangent` in XZ.
pub fn tangent_to_yaw(tangent: Vec3) -> f32 {
    (-tangent.x).atan2(-tangent.z)
}

pub fn tangent_to_quat(tangent: Vec3) -> Quat {
    Quat::from_rotation_y(tangent_to_yaw(tangent))
}

pub fn compute_bounds(control_points: &[Vec3], width: f32) -> RoadBounds {
    let half = width * 0.5;
    let mut min_x = f32::INFINITY;
    let mut max_x = f32::NEG_INFINITY;
    let mut min_z = f32::INFINITY;
    let mut max_z = f32::NEG_INFINITY;
    for p in control_points {
        min_x = min_x.min(p.x - half);
        max_x = max_x.max(p.x + half);
        min_z = min_z.min(p.z - half);
        max_z = max_z.max(p.z + half);
    }
    RoadBounds {
        min_x,
        max_x,
        min_z,
        max_z,
    }
}

fn point_to_segment_dist_sq_xz(px: f32, pz: f32, ax: f32, az: f32, bx: f32, bz: f32) -> f32 {
    let abx = bx - ax;
    let abz = bz - az;
    let len_sq = abx * abx + abz * abz;
    if len_sq < 1e-8 {
        let dx = px - ax;
        let dz = pz - az;
        return dx * dx + dz * dz;
    }
    let t = (((px - ax) * abx + (pz - az) * abz) / len_sq).clamp(0.0, 1.0);
    let dx = px - (ax + abx * t);
    let dz = pz - (az + abz * t);
    dx * dx + dz * dz
}

pub fn distance_to_segment_xz(x: f32, z: f32, segment: &RoadSegment) -> f32 {
    if segment.control_points.len() == 2 {
        let a = segment.control_points[0];
        let b = segment.control_points[1];
        return point_to_segment_dist_sq_xz(x, z, a.x, a.z, b.x, b.z).sqrt();
    }
    let steps = 10;
    let mut best_sq = f32::INFINITY;
    let mut prev = segment.control_points[0];
    for i in 1..=steps {
        let next = sample_bezier(&segment.control_points, i as f32 / steps as f32);
        let d_sq = point_to_segment_dist_sq_xz(x, z, prev.x, prev.z, next.x, next.z);
        if d_sq < best_sq {
            best_sq = d_sq;
        }
        prev = next;
    }
    best_sq.sqrt()
}

pub fn is_on_road(x: f32, z: f32, segments: &[RoadSegment], margin: f32) -> bool {
    for seg in segments {
        if x < seg.bounds.min_x - margin
            || x > seg.bounds.max_x + margin
            || z < seg.bounds.min_z - margin
            || z > seg.bounds.max_z + margin
        {
            continue;
        }
        if distance_to_segment_xz(x, z, seg) < seg.width * 0.5 + margin {
            return true;
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn right_normal_and_yaw_match_bevy_neg_z_forward() {
        let r = right_normal_xz(Vec3::NEG_Z);
        assert!((r - Vec3::X).length() < 1e-5);

        let q = tangent_to_quat(Vec3::NEG_Z);
        assert!((q * Vec3::NEG_Z - Vec3::NEG_Z).length() < 1e-5);

        let q_east = tangent_to_quat(Vec3::X);
        assert!((q_east * Vec3::NEG_Z - Vec3::X).length() < 1e-5);
    }

    #[test]
    fn bezier_endpoints_and_length_are_accurate() {
        let pts = [Vec3::ZERO, Vec3::new(0.0, 0.0, -100.0)];
        assert_eq!(sample_bezier(&pts, 0.0), Vec3::ZERO);
        assert_eq!(sample_bezier(&pts, 1.0), Vec3::new(0.0, 0.0, -100.0));
        assert!((compute_arc_length(&pts, 16) - 100.0).abs() < 1e-4);
    }
}
