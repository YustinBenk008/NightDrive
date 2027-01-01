use bevy::prelude::Vec3;

/// Suspension and tire tuning for one raycast wheel in vehicle-local space
/// (Bevy/Rapier right-handed coordinates: -Z forward, +X right, +Y up).
#[derive(Debug, Clone, Copy)]
pub struct WheelSpec {
    pub name: &'static str,
    pub anchor: Vec3,
    pub radius: f32,
    pub suspension_rest_length: f32,
    pub suspension_travel: f32,
    pub spring_stiffness: f32,
    pub damper_compression: f32,
    pub damper_rebound: f32,
    pub lateral_grip: f32,
    pub longitudinal_grip: f32,
    pub rolling_resistance: f32,
    pub steered: bool,
    pub driven: bool,
    pub handbrake: bool,
}

#[derive(Debug, Clone)]
pub struct VehicleConfig {
    pub width: f32,
    pub height: f32,
    pub length: f32,
    pub mass_kg: f32,
    pub spawn_position: Vec3,
    pub engine_force: f32,
    pub reverse_force: f32,
    pub brake_force: f32,
    pub handbrake_force: f32,
    pub max_speed_mps: f32,
    pub max_steer_angle_rad: f32,
    pub high_speed_steer_angle_rad: f32,
    pub steer_reduction_speed_mps: f32,
    pub aero_drag: f32,
    pub lateral_stiffness: f32,
    pub anti_roll_stiffness: f32,
    pub yaw_damping: f32,
    pub max_angular_speed: f32,
    pub upside_down_threshold: f32,
    pub wheels: [WheelSpec; 4],
}

impl Default for VehicleConfig {
    fn default() -> Self {
        let make_wheel = |name: &'static str, x: f32, z: f32, front: bool| WheelSpec {
            name,
            anchor: Vec3::new(x, -0.18, z),
            radius: 0.34,
            suspension_rest_length: 0.44,
            suspension_travel: 0.22,
            spring_stiffness: 22_000.0,
            damper_compression: 3_200.0,
            damper_rebound: 4_000.0,
            lateral_grip: if front { 1.36 } else { 1.48 },
            longitudinal_grip: 1.25,
            rolling_resistance: 0.016,
            steered: front,
            driven: !front,
            handbrake: !front,
        };

        Self {
            width: 1.78,
            height: 0.58,
            length: 4.20,
            mass_kg: 1_280.0,
            spawn_position: Vec3::new(0.0, 0.94, 5.0),
            engine_force: 11_200.0,
            reverse_force: 5_400.0,
            brake_force: 15_500.0,
            handbrake_force: 10_500.0,
            max_speed_mps: 42.0,
            max_steer_angle_rad: 0.52,
            high_speed_steer_angle_rad: 0.14,
            steer_reduction_speed_mps: 30.0,
            aero_drag: 0.44,
            lateral_stiffness: 3.4,
            anti_roll_stiffness: 11_500.0,
            yaw_damping: 950.0,
            max_angular_speed: 2.6,
            upside_down_threshold: 0.25,
            // -Z is forward in Bevy/Rapier right-handed coordinates.
            wheels: [
                make_wheel("FL", -0.82, -1.34, true),
                make_wheel("FR", 0.82, -1.34, true),
                make_wheel("RL", -0.82, 1.34, false),
                make_wheel("RR", 0.82, 1.34, false),
            ],
        }
    }
}

#[derive(Debug, Clone)]
pub struct ProceduralRoadConfig {
    pub seed: u32,
    pub max_segments: usize,
    pub road_width: f32,
    pub segment_length_min: f32,
    pub segment_length_max: f32,
    pub curve_probability: f32,
    pub curve_angle_min: f32,
    pub curve_angle_max: f32,
    pub junction_probability: f32,
    pub junction_branch_length: f32,
}

impl Default for ProceduralRoadConfig {
    fn default() -> Self {
        Self {
            seed: 0x5EED,
            max_segments: 120,
            road_width: 8.2,
            segment_length_min: 80.0,
            segment_length_max: 145.0,
            curve_probability: 0.45,
            curve_angle_min: 0.175,
            curve_angle_max: 0.72,
            junction_probability: 0.18,
            junction_branch_length: 90.0,
        }
    }
}

#[derive(Debug, Clone)]
pub struct GameplayConfig {
    pub initial_timer_seconds: f32,
    pub delivery_bonus_seconds: f32,
    pub max_timer_seconds: f32,
    pub checkpoint_radius_meters: f32,
    pub min_delivery_distance_meters: f32,
    pub max_delivery_distance_meters: f32,
    pub distance_score_per_meter: f32,
    pub delivery_base_score: u64,
    pub time_bonus_per_second: f32,
    pub start_trigger_speed_mps: f32,
    pub upside_down_grace_seconds: f32,
}

impl Default for GameplayConfig {
    fn default() -> Self {
        Self {
            initial_timer_seconds: 90.0,
            delivery_bonus_seconds: 35.0,
            max_timer_seconds: 180.0,
            checkpoint_radius_meters: 14.0,
            min_delivery_distance_meters: 140.0,
            max_delivery_distance_meters: 420.0,
            distance_score_per_meter: 1.0,
            delivery_base_score: 500,
            time_bonus_per_second: 10.0,
            start_trigger_speed_mps: 1.0,
            upside_down_grace_seconds: 4.0,
        }
    }
}

impl GameplayConfig {
    pub fn validate(&self) -> Result<(), &'static str> {
        if !self.initial_timer_seconds.is_finite() || self.initial_timer_seconds <= 0.0 {
            return Err("initial_timer_seconds must be positive");
        }
        if !self.max_timer_seconds.is_finite()
            || self.max_timer_seconds < self.initial_timer_seconds
        {
            return Err("max_timer_seconds must be >= initial_timer_seconds");
        }
        if !self.checkpoint_radius_meters.is_finite() || self.checkpoint_radius_meters <= 0.0 {
            return Err("checkpoint_radius_meters must be positive");
        }
        if self.min_delivery_distance_meters <= 0.0
            || self.max_delivery_distance_meters < self.min_delivery_distance_meters
        {
            return Err("delivery distance bounds must be positive and ordered");
        }
        if self.upside_down_grace_seconds <= 0.0 {
            return Err("upside_down_grace_seconds must be positive");
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_configs_are_valid() {
        let gp = GameplayConfig::default();
        assert!(gp.validate().is_ok());

        let veh = VehicleConfig::default();
        assert_eq!(veh.wheels.len(), 4);
        assert!(veh.wheels[0].steered && veh.wheels[1].steered);
        assert!(veh.wheels[2].driven && veh.wheels[3].driven);
    }

    #[test]
    fn gameplay_config_rejects_invalid_values() {
        let gp = GameplayConfig {
            initial_timer_seconds: 0.0,
            ..Default::default()
        };
        assert!(gp.validate().is_err());

        let gp2 = GameplayConfig {
            max_timer_seconds: 30.0,
            ..Default::default()
        };
        assert!(gp2.validate().is_err());
    }
}
