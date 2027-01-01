use bevy::prelude::{Quat, Vec3};
use rapier3d::prelude::*;

use crate::road::{
    compute_tangent, right_normal_xz, sample_bezier, tangent_to_quat, RoadNetwork, RoadSegment,
    RoadSegmentType, ROAD_THICKNESS,
};

pub const PHYSICS_DT: f32 = 1.0 / 120.0;
const GROUND_BODY_Y: f32 = -0.17; // + 0.25 half-height -> +0.08 surface (4cm below road top 0.12)

pub const GROUP_WORLD: Group = Group::GROUP_1;
pub const GROUP_VEHICLE: Group = Group::GROUP_2;

pub fn world_collision_groups() -> InteractionGroups {
    InteractionGroups::new(GROUP_WORLD, GROUP_VEHICLE)
}

pub fn vehicle_collision_groups() -> InteractionGroups {
    InteractionGroups::new(GROUP_VEHICLE, GROUP_WORLD)
}

pub fn to_rapier_vec(v: Vec3) -> Vector<f32> {
    vector![v.x, v.y, v.z]
}

pub fn from_rapier_vec(v: Vector<f32>) -> Vec3 {
    Vec3::new(v.x, v.y, v.z)
}

pub fn to_rapier_rot(q: Quat) -> Rotation<f32> {
    rapier3d::na::UnitQuaternion::from_quaternion(rapier3d::na::Quaternion::new(q.w, q.x, q.y, q.z))
}

pub fn from_rapier_rot(r: &Rotation<f32>) -> Quat {
    let q = r.quaternion();
    Quat::from_xyzw(q.i, q.j, q.k, q.w)
}

/// Native Rapier3D physics world owning fixed-timestep simulation, procedural
/// road colliders (cuboids + Bézier trimeshes), and the dynamic ground body.
pub struct PhysicsWorld {
    pub gravity: Vector<f32>,
    pub integration_parameters: IntegrationParameters,
    pub physics_pipeline: PhysicsPipeline,
    pub island_manager: IslandManager,
    pub broad_phase: DefaultBroadPhase,
    pub narrow_phase: NarrowPhase,
    pub rigid_body_set: RigidBodySet,
    pub collider_set: ColliderSet,
    pub impulse_joint_set: ImpulseJointSet,
    pub multibody_joint_set: MultibodyJointSet,
    pub ccd_solver: CCDSolver,
    pub query_pipeline: QueryPipeline,
    ground_body: RigidBodyHandle,
}

impl PhysicsWorld {
    pub fn new(network: &RoadNetwork) -> Self {
        let mut world = Self {
            gravity: vector![0.0, -9.81, 0.0],
            integration_parameters: IntegrationParameters {
                dt: PHYSICS_DT,
                ..Default::default()
            },
            physics_pipeline: PhysicsPipeline::new(),
            island_manager: IslandManager::new(),
            broad_phase: DefaultBroadPhase::new(),
            narrow_phase: NarrowPhase::new(),
            rigid_body_set: RigidBodySet::new(),
            collider_set: ColliderSet::new(),
            impulse_joint_set: ImpulseJointSet::new(),
            multibody_joint_set: MultibodyJointSet::new(),
            ccd_solver: CCDSolver::new(),
            query_pipeline: QueryPipeline::new(),
            ground_body: RigidBodyHandle::invalid(),
        };

        // Large recenterable ground plane gently below the road surface (no cliff drop).
        let ground_body = world
            .rigid_body_set
            .insert(RigidBodyBuilder::fixed().translation(vector![0.0, GROUND_BODY_Y, 0.0]));
        let ground_collider = ColliderBuilder::cuboid(450.0, 0.25, 450.0)
            .collision_groups(world_collision_groups())
            .friction(0.75)
            .build();
        world.collider_set.insert_with_parent(
            ground_collider,
            ground_body,
            &mut world.rigid_body_set,
        );
        world.ground_body = ground_body;

        for seg in &network.segments {
            world.add_road_segment_collider(seg);
        }

        world.query_pipeline.update(&world.collider_set);
        world
    }

    pub fn add_road_segment_collider(&mut self, segment: &RoadSegment) {
        if segment.segment_type == RoadSegmentType::Curve {
            let samples = 24usize;
            let half_w = segment.width * 0.5;
            let mut vertices: Vec<Point<f32>> = Vec::with_capacity((samples + 1) * 2);
            let mut indices: Vec<[u32; 3]> = Vec::with_capacity(samples * 2);

            for i in 0..=samples {
                let t = i as f32 / samples as f32;
                let pt = sample_bezier(&segment.control_points, t);
                let tan = compute_tangent(&segment.control_points, t);
                let right = right_normal_xz(tan);
                let y = pt.y + ROAD_THICKNESS;
                vertices.push(point![pt.x - right.x * half_w, y, pt.z - right.z * half_w]);
                vertices.push(point![pt.x + right.x * half_w, y, pt.z + right.z * half_w]);
            }
            for i in 0..samples {
                let l0 = (i * 2) as u32;
                let r0 = l0 + 1;
                let l1 = l0 + 2;
                let r1 = l0 + 3;
                // Winding ensures +Y upward-facing normals in right-handed space.
                indices.push([l0, r0, r1]);
                indices.push([l0, r1, l1]);
            }

            let body = self.rigid_body_set.insert(RigidBodyBuilder::fixed());
            let collider = ColliderBuilder::trimesh(vertices, indices)
                .collision_groups(world_collision_groups())
                .friction(0.9)
                .build();
            self.collider_set
                .insert_with_parent(collider, body, &mut self.rigid_body_set);
            return;
        }

        let center = (segment.start_point + segment.end_point) * 0.5;
        let rot = tangent_to_quat(segment.start_tangent);
        let iso = Isometry::from_parts(
            Translation::new(
                center.x,
                segment.start_point.y + ROAD_THICKNESS * 0.5,
                center.z,
            ),
            to_rapier_rot(rot),
        );
        let body = self
            .rigid_body_set
            .insert(RigidBodyBuilder::fixed().position(iso));
        let collider = ColliderBuilder::cuboid(
            segment.width * 0.5,
            ROAD_THICKNESS * 0.5,
            segment.length * 0.5,
        )
        .collision_groups(world_collision_groups())
        .friction(0.9)
        .build();
        self.collider_set
            .insert_with_parent(collider, body, &mut self.rigid_body_set);
    }

    pub fn recenter_ground(&mut self, x: f32, z: f32) {
        if let Some(body) = self.rigid_body_set.get_mut(self.ground_body) {
            body.set_translation(vector![x, GROUND_BODY_Y, z], true);
        }
    }

    pub fn step(&mut self) {
        self.physics_pipeline.step(
            &self.gravity,
            &self.integration_parameters,
            &mut self.island_manager,
            &mut self.broad_phase,
            &mut self.narrow_phase,
            &mut self.rigid_body_set,
            &mut self.collider_set,
            &mut self.impulse_joint_set,
            &mut self.multibody_joint_set,
            &mut self.ccd_solver,
            Some(&mut self.query_pipeline),
            &(),
            &(),
        );
    }

    pub fn cast_world_ray(
        &self,
        origin: Vec3,
        dir: Vec3,
        max_toi: f32,
        exclude_body: RigidBodyHandle,
    ) -> Option<(f32, Vec3)> {
        let ray = Ray::new(
            point![origin.x, origin.y, origin.z],
            vector![dir.x, dir.y, dir.z],
        );
        let filter = QueryFilter::default()
            .groups(vehicle_collision_groups())
            .exclude_rigid_body(exclude_body);
        self.query_pipeline
            .cast_ray_and_get_normal(
                &self.rigid_body_set,
                &self.collider_set,
                &ray,
                max_toi,
                true,
                filter,
            )
            .map(|(_, hit)| (hit.time_of_impact, from_rapier_vec(hit.normal)))
    }
}
