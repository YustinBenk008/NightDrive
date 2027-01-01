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

/// Native Rapier3D 4-wheel raycast vehicle controller with analytical
/// spring-damper suspension, anti-roll bars, Pacejka-like tanh slip-angle grip,
/// low roll-center tire force application, high-speed downforce, and smooth
/// stationary hold.
pub struct VehicleController {
    pub config: VehicleConfig,
    pub body_handle: RigidBodyHandle,
    prev_forward_speed: f32,
    brake_hold_time: f32,
    smooth_throttle: f32,
    smooth_brake: f32,
    smooth_steer: f32,
    telemetry: VehicleTelemetry,
}

#[derive(Clone, Copy, Default)]
struct WheelSample {
    contact: bool,
    toi: f32,
    normal: Vec3,
    anchor_world: Vec3,
    compression: f32,
    current_len: f32,
    base_susp_force: f32,
    wheel_steer: f32,
}

impl VehicleController {
    pub fn spawn(world: &mut PhysicsWorld, config: VehicleConfig) -> Self {
        let spawn = config.spawn_position;
        let body = RigidBodyBuilder::dynamic()
            .translation(vector![spawn.x, spawn.y, spawn.z])
            .linear_damping(0.06)
            .angular_damping(0.55)
            .can_sleep(false)
            .build();
        let body_handle = world.rigid_body_set.insert(body);

        let collider =
            ColliderBuilder::cuboid(config.width * 0.5, config.height * 0.5, config.length * 0.5)
                .mass(config.mass_kg)
                .friction(0.25)
                .restitution(0.0)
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
        self.telemetry.longitudinal_accel = 0.0;
        self.telemetry.steer_angle_rad = 0.0;
        self.telemetry.estimated_rpm = 850.0;
        self.telemetry.upside_down = false;
    }

    /// Runs one fixed physics sub-step: smooths inputs, evaluates 4 raycast
    /// wheels with analytical damping and anti-roll bars, applies low-roll-center
    /// tire forces, aerodynamic downforce/drag, and active roll/pitch/yaw damping.
    pub fn step(&mut self, world: &mut PhysicsWorld, raw_input: VehicleInput, dt: f32) {
        let safe_dt = dt.max(1e-4);

        let approach = |cur: f32, target: f32, rate: f32| -> f32 {
            let alpha = 1.0 - (-rate * safe_dt).exp();
            cur + (target - cur) * alpha
        };
        self.smooth_throttle = approach(
            self.smooth_throttle,
            raw_input.throttle.clamp(0.0, 1.0),
            9.0,
        );
        self.smooth_brake = approach(self.smooth_brake, raw_input.brake.clamp(0.0, 1.0), 12.0);
        // Responsive turn-in + brisk self-centering so keyboard steering feels crisp.
        let steer_rate = if raw_input.steering.abs() > 0.05 {
            if raw_input.steering.signum() != self.smooth_steer.signum()
                && self.smooth_steer.abs() > 0.05
            {
                14.0
            } else {
                8.5
            }
        } else {
            11.5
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
        // Smooth nonlinear curve: generous lock at low speed, steady precision at highway speed.
        let smooth_speed_t = speed_t * speed_t * (3.0 - 2.0 * speed_t);
        let max_steer = self.config.max_steer_angle_rad
            + (self.config.high_speed_steer_angle_rad - self.config.max_steer_angle_rad)
                * smooth_speed_t;
        // Positive steering = right turn (negative Y yaw in right-handed coordinates).
        let center_steer = self.smooth_steer * max_steer;

        // Reverse engagement delay when holding brake at near-zero speed.
        if self.smooth_brake > 0.1 && forward_speed < 0.45 {
            self.brake_hold_time += safe_dt;
        } else {
            self.brake_hold_time = 0.0;
        }
        let reversing = self.smooth_brake > 0.1 && self.brake_hold_time >= 0.22;
        let braking = self.smooth_brake > 0.1 && !reversing;

        // Smooth torque taper approaching max_speed_mps.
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
        let reverse_speed_ratio = ((-forward_speed).max(0.0) / 14.0).clamp(0.0, 1.0);
        let reverse_force_per_wheel = if reversing {
            (-self.config.reverse_force * self.smooth_brake * (1.0 - reverse_speed_ratio))
                / n_driven
        } else {
            0.0
        };

        let wheelbase = 2.68_f32;
        let track_width = 1.64_f32;

        // ── Pass 1: Raycast all 4 wheels + analytical suspension damping ──
        let mut samples = [WheelSample::default(); 4];
        for (i, w) in self.config.wheels.iter().enumerate() {
            let anchor_world = pos + rot * w.anchor;
            let max_ray = w.suspension_rest_length + w.suspension_travel + w.radius;

            let wheel_steer = if w.steered && center_steer.abs() > 1e-4 {
                let turn_radius = wheelbase / center_steer.abs().tan();
                let is_inner = (center_steer > 0.0 && w.anchor.x > 0.0)
                    || (center_steer < 0.0 && w.anchor.x < 0.0);
                let r = if is_inner {
                    (turn_radius - track_width * 0.5).max(0.6)
                } else {
                    turn_radius + track_width * 0.5
                };
                center_steer.signum() * (wheelbase / r).atan()
            } else {
                0.0
            };

            let Some((toi, normal)) =
                world.cast_world_ray(anchor_world, down, max_ray, self.body_handle)
            else {
                samples[i] = WheelSample {
                    contact: false,
                    anchor_world,
                    current_len: w.suspension_rest_length + w.suspension_travel,
                    wheel_steer,
                    ..Default::default()
                };
                continue;
            };

            let current_len =
                (toi - w.radius).clamp(0.05, w.suspension_rest_length + w.suspension_travel);
            let compression = (w.suspension_rest_length - current_len).max(0.0);

            // Analytical compression velocity from rigid-body velocity at the wheel hub:
            // eliminates finite-difference spike jitter across road segment seams.
            let anchor_vel = linvel + angvel.cross(anchor_world - pos);
            let compression_vel = -anchor_vel.dot(up);

            let damper = if compression_vel >= 0.0 {
                w.damper_compression
            } else {
                w.damper_rebound
            };
            let base_susp_force =
                (compression * w.spring_stiffness + compression_vel * damper).clamp(0.0, 12_000.0);

            samples[i] = WheelSample {
                contact: true,
                toi,
                normal,
                anchor_world,
                compression,
                current_len,
                base_susp_force,
                wheel_steer,
            };
        }

        // ── Pass 2: Front & Rear Anti-Roll Bars (Sway Bars) ──
        let mut susp_forces = [
            samples[0].base_susp_force,
            samples[1].base_susp_force,
            samples[2].base_susp_force,
            samples[3].base_susp_force,
        ];
        if samples[0].contact && samples[1].contact {
            let front_arb =
                (samples[0].compression - samples[1].compression) * self.config.anti_roll_stiffness;
            susp_forces[0] = (susp_forces[0] + front_arb).clamp(0.0, 14_000.0);
            susp_forces[1] = (susp_forces[1] - front_arb).clamp(0.0, 14_000.0);
        }
        if samples[2].contact && samples[3].contact {
            let rear_arb = (samples[2].compression - samples[3].compression)
                * (self.config.anti_roll_stiffness * 0.85);
            susp_forces[2] = (susp_forces[2] + rear_arb).clamp(0.0, 14_000.0);
            susp_forces[3] = (susp_forces[3] - rear_arb).clamp(0.0, 14_000.0);
        }

        // ── Pass 3: Tire forces applied at low roll center (no rollover on hard turns) ──
        let mut susp_applications: [(Vec3, Vec3); 4] = [(Vec3::ZERO, Vec3::ZERO); 4];
        let mut tire_applications: [(Vec3, Vec3); 4] = [(Vec3::ZERO, Vec3::ZERO); 4];
        let mut wheel_states = [WheelRuntimeState::default(); 4];
        let mut grounded_wheels = 0usize;

        for (i, w) in self.config.wheels.iter().enumerate() {
            let s = samples[i];
            let load = susp_forces[i];
            if !s.contact || load <= 1e-3 {
                wheel_states[i] = WheelRuntimeState {
                    contact: s.contact,
                    compression: s.compression,
                    steer_angle_rad: s.wheel_steer,
                    load: 0.0,
                    suspension_length: s.current_len,
                    lateral_slip: 0.0,
                };
                continue;
            }
            grounded_wheels += 1;

            let contact_point = s.anchor_world + down * s.toi;
            let contact_vel = linvel + angvel.cross(contact_point - pos);

            // Rotate wheel heading around local up by -wheel_steer (positive steer = right turn).
            let steer_rot = Quat::from_axis_angle(up, -s.wheel_steer);
            let w_forward = steer_rot * forward;
            let w_right = steer_rot * right;

            let w_fwd_speed = contact_vel.dot(w_forward);
            let w_lat_speed = contact_vel.dot(w_right);

            let mut desired_long = 0.0_f32;
            if w.driven {
                desired_long += throttle_force_per_wheel + reverse_force_per_wheel;
            }
            if braking {
                let brake_ramp = (w_fwd_speed / 1.4).clamp(-1.0, 1.0);
                desired_long -= brake_ramp * (self.config.brake_force * self.smooth_brake * 0.25);
            }
            if raw_input.handbrake && w.handbrake {
                let hb_ramp = (w_fwd_speed / 1.8).clamp(-1.0, 1.0);
                desired_long -= hb_ramp * (self.config.handbrake_force * 0.5);
            }

            let lat_grip = if raw_input.handbrake && w.handbrake {
                w.lateral_grip * 0.36
            } else {
                w.lateral_grip
            };

            let max_long = load * w.longitudinal_grip;
            let max_lat = load * lat_grip;

            // Smooth Pacejka-inspired slip-angle curve: rock-solid at 0 km/h (no idle
            // chatter), crisp bite into corners, progressive drift past the limit.
            let ref_speed = w_fwd_speed.abs().max(4.5);
            let slip_ratio = w_lat_speed / ref_speed;
            let desired_lat = -max_lat * (slip_ratio * self.config.lateral_stiffness).tanh();

            // Friction ellipse clamp combining longitudinal + lateral grip budgets.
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

            let roll_scale = (w_fwd_speed / 1.2).clamp(-1.0, 1.0);
            let f_roll = -w.rolling_resistance * load * roll_scale;

            // Vertical suspension acts at wheel hub anchor; horizontal tire forces act
            // near the chassis roll center (-0.05m below CoM) so hard cornering leans
            // realistically without flipping the vehicle over.
            susp_applications[i] = (s.normal * load, s.anchor_world);
            let roll_center_point = pos + rot * Vec3::new(w.anchor.x, -0.05, w.anchor.z);
            tire_applications[i] = (
                w_forward * (f_long + f_roll) + w_right * f_lat,
                roll_center_point,
            );

            wheel_states[i] = WheelRuntimeState {
                contact: true,
                compression: s.compression,
                steer_angle_rad: s.wheel_steer,
                load,
                suspension_length: s.current_len,
                lateral_slip: w_lat_speed.abs(),
            };
        }

        // ── Pass 4: Apply forces, aero downforce, parking hold, and active stability ──
        if let Some(body) = world.rigid_body_set.get_mut(self.body_handle) {
            for (force, point) in susp_applications {
                if force.length_squared() > 1e-6 {
                    body.add_force_at_point(
                        to_rapier_vec(force),
                        point![point.x, point.y, point.z],
                        true,
                    );
                }
            }
            for (force, point) in tire_applications {
                if force.length_squared() > 1e-6 {
                    body.add_force_at_point(
                        to_rapier_vec(force),
                        point![point.x, point.y, point.z],
                        true,
                    );
                }
            }

            // Aerodynamic drag + subtle speed-dependent downforce for highway composure.
            let drag = -linvel * (self.config.aero_drag * speed_3d);
            let downforce = if grounded_wheels >= 2 {
                -Vec3::Y * (0.65 * horizontal_speed * horizontal_speed)
            } else {
                Vec3::ZERO
            };
            body.add_force(to_rapier_vec(drag + downforce), true);

            // Rock-solid stationary hold when parked (eliminates creep and idle tremor).
            if grounded_wheels >= 2
                && self.smooth_throttle < 0.02
                && !reversing
                && horizontal_speed < 0.45
            {
                let horiz_vel = Vec3::new(linvel.x, 0.0, linvel.z);
                body.add_force(to_rapier_vec(-horiz_vel * 2_400.0), true);
            }

            // Active chassis roll & pitch damping + soft upright stabilization so
            // uneven shoulders or hard turns keep all 4 wheels planted.
            let roll_rate = angvel.dot(forward);
            let pitch_rate = angvel.dot(right);
            let yaw_rate = angvel.dot(up);

            let roll_damp_torque = forward * (-roll_rate * 2_600.0);
            let pitch_damp_torque = right * (-pitch_rate * 2_200.0);

            let upright_torque = if grounded_wheels >= 1 && up.y > 0.35 {
                let tilt_axis = up.cross(Vec3::Y);
                let tilt_mag = tilt_axis.length();
                if tilt_mag > 0.015 {
                    (tilt_axis * 8_500.0).clamp_length_max(7_500.0)
                } else {
                    Vec3::ZERO
                }
            } else {
                Vec3::ZERO
            };

            // Subtle yaw damping (relaxed during handbrake drift).
            let yaw_scale = if raw_input.handbrake { 0.25 } else { 1.0 };
            let expected_yaw = -(forward_speed * center_steer.tan()) / wheelbase;
            let yaw_torque = ((expected_yaw - yaw_rate) * self.config.yaw_damping * yaw_scale)
                .clamp(-2_400.0, 2_400.0);

            body.add_torque(
                to_rapier_vec(
                    roll_damp_torque + pitch_damp_torque + upright_torque + up * yaw_torque,
                ),
                true,
            );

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

        // Smooth 5-speed 1980s ICE RPM curve for tachometer & engine audio pitch.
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
    use crate::physics::PHYSICS_DT;
    use crate::road::generate_road_network;

    #[test]
    fn vehicle_settles_quietly_without_jitter_and_accelerates_forward() {
        let net = generate_road_network(&ProceduralRoadConfig {
            seed: 42,
            max_segments: 12,
            ..Default::default()
        });
        let mut world = PhysicsWorld::new(&net);
        let mut vehicle = VehicleController::spawn(&mut world, VehicleConfig::default());

        // Settle onto the road for 1.5 seconds at 120 Hz.
        for _ in 0..180 {
            vehicle.step(&mut world, VehicleInput::default(), PHYSICS_DT);
            world.step();
            vehicle.sync_from_world(&world);
        }
        assert!(
            vehicle.telemetry().grounded,
            "vehicle should settle grounded"
        );
        assert_eq!(vehicle.telemetry().grounded_wheels, 4);
        assert!(!vehicle.telemetry().upside_down);
        assert!(vehicle.telemetry().horizontal_speed_mps < 0.05);

        // Measure idle vertical & angular jitter over 1 full second: should be near zero.
        let mut min_y = f32::MAX;
        let mut max_y = f32::MIN;
        for _ in 0..120 {
            vehicle.step(&mut world, VehicleInput::default(), PHYSICS_DT);
            world.step();
            vehicle.sync_from_world(&world);
            let y = vehicle.telemetry().position.y;
            min_y = min_y.min(y);
            max_y = max_y.max(y);
        }
        assert!(
            (max_y - min_y) < 0.008,
            "idle suspension should not shake (dy = {:.5} m)",
            max_y - min_y
        );

        let start_z = vehicle.telemetry().position.z;

        // Hold throttle for 2 seconds -> moves forward along -Z.
        for _ in 0..240 {
            vehicle.step(
                &mut world,
                VehicleInput {
                    throttle: 1.0,
                    ..Default::default()
                },
                PHYSICS_DT,
            );
            world.step();
            vehicle.sync_from_world(&world);
        }
        assert!(
            vehicle.telemetry().position.z < start_z - 6.0,
            "vehicle should drive forward along -Z (start_z={}, now={})",
            start_z,
            vehicle.telemetry().position.z
        );
        assert!(vehicle.telemetry().speed_kph > 25.0);

        // Reset restores spawn position cleanly.
        vehicle.reset(&mut world);
        assert!(
            (vehicle.telemetry().position.z - VehicleConfig::default().spawn_position.z).abs()
                < 1e-3
        );
    }

    #[test]
    fn high_speed_full_lock_cornering_does_not_roll_over() {
        let net = generate_road_network(&ProceduralRoadConfig {
            seed: 42,
            max_segments: 12,
            ..Default::default()
        });
        let mut world = PhysicsWorld::new(&net);
        let mut vehicle = VehicleController::spawn(&mut world, VehicleConfig::default());

        // Accelerate hard straight for 3.5 seconds (~80-100 km/h).
        for _ in 0..420 {
            vehicle.step(
                &mut world,
                VehicleInput {
                    throttle: 1.0,
                    ..Default::default()
                },
                PHYSICS_DT,
            );
            world.step();
            vehicle.sync_from_world(&world);
        }
        assert!(
            vehicle.telemetry().speed_kph > 65.0,
            "expected highway speed before turn, got {:.1} km/h",
            vehicle.telemetry().speed_kph
        );

        // Violently crank full-right then full-left steering (slalom / moose test) at speed.
        let mut min_up_y = 1.0_f32;
        for step in 0..360 {
            let steering = if step < 180 { 1.0 } else { -1.0 };
            vehicle.step(
                &mut world,
                VehicleInput {
                    throttle: 0.7,
                    steering,
                    ..Default::default()
                },
                PHYSICS_DT,
            );
            world.step();
            vehicle.sync_from_world(&world);
            let up_y = (vehicle.telemetry().rotation * Vec3::Y).y;
            min_up_y = min_up_y.min(up_y);
            assert!(
                !vehicle.telemetry().upside_down,
                "vehicle rolled over during hard cornering at step {} (up.y = {:.3})",
                step,
                up_y
            );
        }
        assert!(
            min_up_y > 0.88,
            "vehicle leaned excessively during hard slalom (min up.y = {:.3})",
            min_up_y
        );
    }
}
