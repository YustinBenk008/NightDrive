pub mod generator;
pub mod math;

pub use generator::{generate_road_network, RoadNetwork, SeededRng};
pub use math::{
    compute_arc_length, compute_bounds, compute_tangent, distance_to_segment_xz, is_on_road,
    right_normal_xz, sample_bezier, tangent_to_quat, tangent_to_yaw, RoadBounds, RoadSegment,
    RoadSegmentType, ROAD_THICKNESS,
};
