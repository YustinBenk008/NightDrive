use bevy::prelude::{Quat, Vec3};
use rapier3d::prelude::*;

use crate::config::VehicleConfig;
use crate::physics::world::{
    from_rapier_rot, from_rapier_vec, to_rapier_vec, vehicle_collision_groups, PhysicsWorld,
};

#[derive(Debug, Clone, Copy, Default)]
pub struct VehicleInput {
    pub throttle: f32,
    pub brake: f32,
    pub steering: f32,
    pub handbrake: bool,
}

#[derive(Debug, Clone, Copy, Default)]
pub struct WheelRuntimeState {
    pub contact: bool,
    pub compression: f32,
    pub steer_angle_rad: f32,
    pub load: f32,
    pub suspension_length: f32,
    pub lateral_slip: f32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DriveDirection {
    Forward,
    Neutral,
    Reverse,
}

#[derive(Debug, Clone, Copy)]
pub struct VehicleTelemetry {
    pub position: Vec3,
    pub rotation: Quat,
    pub linear_velocity: Vec3,
    pub horizontal_speed_mps: f32,
    pub speed_kph: f32,
    pub forward_speed_mps: f32,
    pub longitudinal_accel: f32,
    pub steer_angle_rad: f32,
    pub estimated_rpm: f32,
    pub grounded: bool,
    pub grounded_wheels: usize,
    pub upside_down: bool,
    pub handbrake: bool,
    pub direction: DriveDirection,
    pub wheels: [WheelRuntimeState; 4],
}

/// Native Rapier3D 4-wheel raycast vehicle controller with Ackermann steering,
/// spring-damper suspension, friction-ellipse tire model, high-speed torque
/// taper, and handbrake yaw relief.
pub struct VehicleController {
    pub config: VehicleConfig,
    pub body_handle: RigidBodyHandle,
    prev_compressions: [f32; 4],
    prev_forward_speed: f32,
    brake_hold_time: f32,
    smooth_throttle: f32,
    smooth_brake: f32,
    smooth_steer: f32,
    telemetry: VehicleTelemetry,
}

impl VehicleController {
    pub fn spawn(world: &mut PhysicsWorld, config: VehicleConfig) -> Self {
        let spawn = config.spawn_position;
        let body = RigidBodyBuilder::dynamic()
            .translation(vector![spawn.x, spawn.y, spawn.z])
            .linear_damping(0.08)
            .angular_damping(0.45)
            .can_sleep(false)
            .build();
        let body_handle = world.rigid_body_set.insert(body);

        let collider =
            ColliderBuilder::cuboid(config.width * 0.5, config.height * 0.5, config.length * 0.5)
                .mass(config.mass_kg)
                .friction(0.35)
                .restitution(0.05)
                .collision_groups(vehicle_collision_groups())
                .build();
        world
            .collider_set
            .insert_with_parent(collider, body_handle, &mut world.rigid_body_set);

        let telemetry = VehicleTelemetry {
            position: spawn,
            rotation: Quat::IDENTITY,
            linear_velocity: Vec3::ZERO,
            horizontal_speed_mps: 0.0,
            speed_kph: 0.0,
            forward_speed_mps: 0.0,
            longitudinal_accel: 0.0,
            steer_angle_rad: 0.0,
            estimated_rpm: 850.0,
            grounded: false,
            grounded_wheels: 0,
            upside_down: false,
            handbrake: false,
            direction: DriveDirection::Neutral,
            wheels: [WheelRuntimeState::default(); 4],
        };

        Self {
            config,
            body_handle,
            prev_compressions: [0.0; 4],
            prev_forward_speed: 0.0,
            brake_hold_time: 0.0,
            smooth_throttle: 0.0,
            smooth_brake: 0.0,
            smooth_steer: 0.0,
            telemetry,
        }
    }

    pub fn telemetry(&self) -> &VehicleTelemetry {
        &self.telemetry
    }

    pub fn reset(&mut self, world: &mut PhysicsWorld) {
        let sp = self.config.spawn_position;
        if let Some(body) = world.rigid_body_set.get_mut(self.body_handle) {
            body.set_position(Isometry::translation(sp.x, sp.y, sp.z), true);
            body.set_linvel(vector![0.0, 0.0, 0.0], true);
            body.set_angvel(vector![0.0, 0.0, 0.0], true);
            body.reset_forces(true);
            body.reset_torques(true);
        }
        self.prev_compressions = [0.0; 4];
        self.prev_forward_speed = 0.0;
        self.brake_hold_time = 0.0;
        self.smooth_throttle = 0.0;
        self.smooth_brake = 0.0;
        self.smooth_steer = 0.0;
        self.telemetry.position = sp;
        self.telemetry.rotation = Quat::IDENTITY;
        self.telemetry.linear_velocity = Vec3::ZERO;
        self.telemetry.horizontal_speed_mps = 0.0;
        self.telemetry.speed_kph = 0.0;
        self.telemetry.forward_speed_mps = 0.0;
        self.telemetry.steer_angle_rad = 0.0;
        self.telemetry.estimated_rpm = 850.0;
        self.telemetry.upside_down = false;
    }

    /// Runs one fixed physics sub-step: smooths inputs, evaluates 4 raycast
    /// wheels, applies suspension/tire/drag/yaw-damping forces, and updates telemetry.
    pub fn step(&mut self, world: &mut PhysicsWorld, raw_input: VehicleInput, dt: f32) {
        let safe_dt = dt.max(1e-4);

        // Smooth keyboard inputs for responsive late-80s sedan feel.
        let approach = |cur: f32, target: f32, rate: f32| -> f32 {
            let alpha = 1.0 - (-rate * safe_dt).exp();
            cur + (target - cur) * alpha
        };
        self.smooth_throttle = approach(
            self.smooth_throttle,
            raw_input.throttle.clamp(0.0, 1.0),
            8.0,
        );
        self.smooth_brake = approach(self.smooth_brake, raw_input.brake.clamp(0.0, 1.0), 10.0);
        let steer_rate = if raw_input.steering.abs() > 0.05 {
            7.5
        } else {
            9.0
        };
        self.smooth_steer = approach(
            self.smooth_steer,
            raw_input.steering.clamp(-1.0, 1.0),
            steer_rate,
        );

        let (pos, rot, linvel, angvel) = {
            let Some(body) = world.rigid_body_set.get_mut(self.body_handle) else {
                return;
            };
            body.reset_forces(true);
            body.reset_torques(true);
            (
                from_rapier_vec(*body.translation()),
                from_rapier_rot(body.rotation()),
                from_rapier_vec(*body.linvel()),
                from_rapier_vec(*body.angvel()),
            )
        };

        let forward = rot * Vec3::NEG_Z;
        let right = rot * Vec3::X;
        let up = rot * Vec3::Y;
        let down = -up;

        let forward_speed = linvel.dot(forward);
        let speed_3d = linvel.length();
        let horizontal_speed = linvel.x.hypot(linvel.z);

        // Speed-sensitive steering angle + Ackermann geometry.
        let speed_t = (forward_speed.abs() / self.config.steer_reduction_speed_mps).clamp(0.0, 1.0);
        let max_steer = self.config.max_steer_angle_rad
            + (self.config.high_speed_steer_angle_rad - self.config.max_steer_angle_rad) * speed_t;
        // Positive steering = right turn (negative Y yaw in right-handed coordinates).
        let center_steer = self.smooth_steer * max_steer;

        // Reverse engagement delay when holding brake at near-zero speed.
        if self.smooth_brake > 0.1 && forward_speed < 0.4 {
            self.brake_hold_time += safe_dt;
        } else {
            self.brake_hold_time = 0.0;
        }
        let reversing = self.smooth_brake > 0.1 && self.brake_hold_time >= 0.25;
        let braking = self.smooth_brake > 0.1 && !reversing;

        // High-speed torque taper approaching max_speed_mps.
        let speed_ratio = (forward_speed.max(0.0) / self.config.max_speed_mps).clamp(0.0, 1.0);
        let drive_factor = (1.0 - speed_ratio * speed_ratio).max(0.0);
        let n_driven = self
            .config
            .wheels
            .iter()
            .filter(|w| w.driven)
            .count()
            .max(1) as f32;
        let throttle_force_per_wheel =
            (self.config.engine_force * self.smooth_throttle * drive_factor) / n_driven;
        let reverse_force_per_wheel = if reversing {
            (-self.config.reverse_force * self.smooth_brake) / n_driven
        } else {
            0.0
        };

        let wheelbase = 2.64_f32;
        let track_width = 1.56_f32;

        let mut wheel_forces: [(Vec3, Vec3); 4] = [(Vec3::ZERO, Vec3::ZERO); 4];
        let mut wheel_states = [WheelRuntimeState::default(); 4];
        let mut grounded_wheels = 0usize;

        for (i, w) in self.config.wheels.iter().enumerate() {
            let anchor_world = pos + rot * w.anchor;
            let max_ray = w.suspension_rest_length + w.suspension_travel + w.radius;

            let wheel_steer = if w.steered && center_steer.abs() > 1e-4 {
                let turn_radius = wheelbase / center_steer.abs().tan();
                let is_inner = (center_steer > 0.0 && w.anchor.x > 0.0)
                    || (center_steer < 0.0 && w.anchor.x < 0.0);
                let r = if is_inner {
                    (turn_radius - track_width * 0.5).max(0.5)
                } else {
                    turn_radius + track_width * 0.5
                };
                center_steer.signum() * (wheelbase / r).atan()
            } else {
                0.0
            };

            let hit = world.cast_world_ray(anchor_world, down, max_ray, self.body_handle);
            let Some((toi, normal)) = hit else {
                self.prev_compressions[i] = 0.0;
                wheel_states[i] = WheelRuntimeState {
                    contact: false,
                    compression: 0.0,
                    steer_angle_rad: wheel_steer,
                    load: 0.0,
                    suspension_length: w.suspension_rest_length + w.suspension_travel,
                    lateral_slip: 0.0,
                };
                continue;
            };

            let current_len =
                (toi - w.radius).clamp(0.05, w.suspension_rest_length + w.suspension_travel);
            let compression = (w.suspension_rest_length - current_len).max(0.0);
            let compression_vel = (compression - self.prev_compressions[i]) / safe_dt;
            self.prev_compressions[i] = compression;

            let damper = if compression_vel >= 0.0 {
                w.damper_compression
            } else {
                w.damper_rebound
            };
            let suspension_force =
                (compression * w.spring_stiffness + compression_vel * damper).max(0.0);

            if suspension_force <= 1e-3 {
                wheel_states[i] = WheelRuntimeState {
                    contact: true,
                    compression,
                    steer_angle_rad: wheel_steer,
                    load: 0.0,
                    suspension_length: current_len,
                    lateral_slip: 0.0,
                };
                continue;
            }
            grounded_wheels += 1;

            let contact_point = anchor_world + down * toi;
            let rel = contact_point - pos;
            let contact_vel = linvel + angvel.cross(rel);

            // Rotate wheel heading around local up by -wheel_steer (positive steer = right turn).
            let steer_rot = Quat::from_axis_angle(up, -wheel_steer);
            let w_forward = steer_rot * forward;
            let w_right = steer_rot * right;

            let w_fwd_speed = contact_vel.dot(w_forward);
            let w_lat_speed = contact_vel.dot(w_right);

            let mut desired_long = 0.0_f32;
            if w.driven {
                desired_long += throttle_force_per_wheel + reverse_force_per_wheel;
            }
            if braking && w_fwd_speed.abs() > 0.15 {
                desired_long -=
                    w_fwd_speed.signum() * (self.config.brake_force * self.smooth_brake * 0.25);
            }
            if raw_input.handbrake && w.handbrake && w_fwd_speed.abs() > 0.2 {
                desired_long -= w_fwd_speed.signum() * (self.config.handbrake_force * 0.5);
            }

            let lat_grip = if raw_input.handbrake && w.handbrake {
                w.lateral_grip * 0.42
            } else {
                w.lateral_grip
            };

            let max_long = suspension_force * w.longitudinal_grip;
            let max_lat = suspension_force * lat_grip;
            let desired_lat =
                -w_lat_speed * self.config.lateral_stiffness * (suspension_force / 3_200.0);

            // Friction ellipse clamp.
            let nx = if max_long > 1e-3 {
                desired_long / max_long
            } else {
                0.0
            };
            let ny = if max_lat > 1e-3 {
                desired_lat / max_lat
            } else {
                0.0
            };
            let ellipse = nx.hypot(ny);
            let scale = if ellipse > 1.0 { 1.0 / ellipse } else { 1.0 };
            let f_long = desired_long * scale;
            let f_lat = desired_lat * scale;

            let roll_scale = (w_fwd_speed / 1.0).clamp(-1.0, 1.0);
            let f_roll = -w.rolling_resistance * suspension_force * roll_scale;

            let total_force =
                normal * suspension_force + w_forward * (f_long + f_roll) + w_right * f_lat;

            wheel_forces[i] = (total_force, contact_point);
            wheel_states[i] = WheelRuntimeState {
                contact: true,
                compression,
                steer_angle_rad: wheel_steer,
                load: suspension_force,
                suspension_length: current_len,
                lateral_slip: w_lat_speed.abs(),
            };
        }

        // Apply forces, aerodynamic drag, and yaw stabilization to the Rapier chassis body.
        if let Some(body) = world.rigid_body_set.get_mut(self.body_handle) {
            for (force, point) in wheel_forces {
                if force.length_squared() > 1e-6 {
                    body.add_force_at_point(
                        to_rapier_vec(force),
                        point![point.x, point.y, point.z],
                        true,
                    );
                }
            }

            // Aerodynamic drag.
            let drag = -linvel * (self.config.aero_drag * speed_3d);
            body.add_force(to_rapier_vec(drag), true);

            // Soft yaw stabilization (reduced during handbrake drift).
            let yaw_scale = if raw_input.handbrake { 0.35 } else { 1.0 };
            let yaw_rate = angvel.dot(up);
            let expected_yaw = -(forward_speed * center_steer.tan()) / wheelbase;
            let yaw_torque = ((expected_yaw - yaw_rate) * self.config.yaw_damping * yaw_scale)
                .clamp(-4_500.0, 4_500.0);
            body.add_torque(to_rapier_vec(up * yaw_torque), true);

            // Soft angular speed cap to prevent violent tumbling.
            let ang_speed = angvel.length();
            if ang_speed > self.config.max_angular_speed {
                let s = self.config.max_angular_speed / ang_speed;
                body.set_angvel(to_rapier_vec(angvel * s), true);
            }
        }

        let accel = (forward_speed - self.prev_forward_speed) / safe_dt;
        self.prev_forward_speed = forward_speed;

        let direction = if forward_speed > 0.35 {
            DriveDirection::Forward
        } else if forward_speed < -0.35 {
            DriveDirection::Reverse
        } else {
            DriveDirection::Neutral
        };

        // Estimated 1980s 4-speed ICE RPM curve for tachometer & engine audio pitch.
        let speed_rpm = (horizontal_speed / self.config.max_speed_mps).clamp(0.0, 1.0) * 5_200.0;
        let throttle_kick = self.smooth_throttle * 950.0;
        let estimated_rpm = (850.0 + speed_rpm + throttle_kick).clamp(800.0, 6_800.0);

        self.telemetry = VehicleTelemetry {
            position: pos,
            rotation: rot,
            linear_velocity: linvel,
            horizontal_speed_mps: horizontal_speed,
            speed_kph: horizontal_speed * 3.6,
            forward_speed_mps: forward_speed,
            longitudinal_accel: accel.clamp(-30.0, 30.0),
            steer_angle_rad: center_steer,
            estimated_rpm,
            grounded: grounded_wheels > 0,
            grounded_wheels,
            upside_down: up.y < self.config.upside_down_threshold,
            handbrake: raw_input.handbrake,
            direction,
            wheels: wheel_states,
        };
    }

    pub fn sync_from_world(&mut self, world: &PhysicsWorld) {
        if let Some(body) = world.rigid_body_set.get(self.body_handle) {
            self.telemetry.position = from_rapier_vec(*body.translation());
            self.telemetry.rotation = from_rapier_rot(body.rotation());
            let lv = from_rapier_vec(*body.linvel());
            self.telemetry.linear_velocity = lv;
            self.telemetry.horizontal_speed_mps = lv.x.hypot(lv.z);
            self.telemetry.speed_kph = self.telemetry.horizontal_speed_mps * 3.6;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::ProceduralRoadConfig;
    use crate::road::generate_road_network;

    #[test]
    fn vehicle_settles_grounded_on_origin_road_and_accelerates_forward() {
        let net = generate_road_network(&ProceduralRoadConfig {
            seed: 42,
            max_segments: 12,
            ..Default::default()
        });
        let mut world = PhysicsWorld::new(&net);
        let mut vehicle = VehicleController::spawn(&mut world, VehicleConfig::default());

        // Settle onto the road with zero throttle.
        for _ in 0..90 {
            vehicle.step(&mut world, VehicleInput::default(), 1.0 / 60.0);
            world.step();
            vehicle.sync_from_world(&world);
        }
        assert!(
            vehicle.telemetry().grounded,
            "vehicle should settle grounded"
        );
        assert!(!vehicle.telemetry().upside_down);
        assert!(vehicle.telemetry().horizontal_speed_mps < 0.25);

        let start_z = vehicle.telemetry().position.z;

        // Hold throttle for 2 seconds -> moves forward along -Z.
        for _ in 0..120 {
            vehicle.step(
                &mut world,
                VehicleInput {
                    throttle: 1.0,
                    ..Default::default()
                },
                1.0 / 60.0,
            );
            world.step();
            vehicle.sync_from_world(&world);
        }
        assert!(
            vehicle.telemetry().position.z < start_z - 5.0,
            "vehicle should drive forward along -Z (start_z={}, now={})",
            start_z,
            vehicle.telemetry().position.z
        );
        assert!(vehicle.telemetry().speed_kph > 15.0);

        // Reset restores spawn position cleanly.
        vehicle.reset(&mut world);
        assert!(
            (vehicle.telemetry().position.z - VehicleConfig::default().spawn_position.z).abs()
                < 1e-3
        );
    }
}
