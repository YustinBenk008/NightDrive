use bevy::prelude::Vec3;
use std::collections::HashSet;

use crate::config::GameplayConfig;
use crate::gameplay::planner::{select_next_delivery_target, DeliveryTarget};
use crate::persistence::{RunSummary, SaveSystem};
use crate::road::RoadNetwork;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GameplayPhase {
    Ready,
    Active,
    GameOver,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GameOverReason {
    TimeExpired,
    RolledOver,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GameplayEvent {
    Started,
    DeliveryCompleted,
    GameOver,
}

#[derive(Debug, Clone, Copy)]
pub struct GameplayFrameInput {
    pub position: Vec3,
    pub forward: Vec3,
    pub horizontal_speed_mps: f32,
    pub throttle: f32,
    pub upside_down: bool,
}

#[derive(Debug, Clone)]
pub struct GameplaySnapshot {
    pub phase: GameplayPhase,
    pub timer_seconds: f32,
    pub distance_meters: f32,
    pub score: u64,
    pub deliveries_completed: u32,
    pub best_score: u64,
    pub is_new_record: bool,
    pub target_label: &'static str,
    pub target_distance_meters: f32,
    /// Signed bearing in radians from vehicle forward (`-Z`) to target: `+right`, `-left`.
    pub target_bearing_rad: f32,
    pub upside_down_warning: bool,
    pub game_over_reason: Option<GameOverReason>,
    pub last_event: Option<GameplayEvent>,
}

/// Pure Phase 7 gameplay state machine (Ready -> Active -> GameOver).
pub struct GameplayController {
    config: GameplayConfig,
    spawn_position: Vec3,
    save_system: SaveSystem,
    phase: GameplayPhase,
    timer_seconds: f32,
    distance_meters: f32,
    delivery_bonus_points: u64,
    deliveries_completed: u32,
    visited_segments: HashSet<u32>,
    current_target: Option<DeliveryTarget>,
    last_position: Vec3,
    upside_down_seconds: f32,
    game_over_reason: Option<GameOverReason>,
    is_new_record: bool,
    last_event: Option<GameplayEvent>,
    target_distance_meters: f32,
    target_bearing_rad: f32,
}

impl GameplayController {
    pub fn new(
        network: &RoadNetwork,
        spawn_position: Vec3,
        save_system: SaveSystem,
        config: GameplayConfig,
    ) -> Self {
        config.validate().expect("invalid GameplayConfig");
        let mut ctrl = Self {
            timer_seconds: config.initial_timer_seconds,
            config,
            spawn_position,
            save_system,
            phase: GameplayPhase::Ready,
            distance_meters: 0.0,
            delivery_bonus_points: 0,
            deliveries_completed: 0,
            visited_segments: HashSet::new(),
            current_target: None,
            last_position: spawn_position,
            upside_down_seconds: 0.0,
            game_over_reason: None,
            is_new_record: false,
            last_event: None,
            target_distance_meters: 0.0,
            target_bearing_rad: 0.0,
        };
        ctrl.assign_next_target(network, spawn_position);
        ctrl
    }

    pub fn phase(&self) -> GameplayPhase {
        self.phase
    }

    pub fn current_target(&self) -> Option<&DeliveryTarget> {
        self.current_target.as_ref()
    }

    pub fn score(&self) -> u64 {
        (self.distance_meters * self.config.distance_score_per_meter).floor() as u64
            + self.delivery_bonus_points
    }

    pub fn reset_run(&mut self, network: &RoadNetwork, spawn_position: Vec3) {
        self.spawn_position = spawn_position;
        self.phase = GameplayPhase::Ready;
        self.timer_seconds = self.config.initial_timer_seconds;
        self.distance_meters = 0.0;
        self.delivery_bonus_points = 0;
        self.deliveries_completed = 0;
        self.visited_segments.clear();
        self.last_position = spawn_position;
        self.upside_down_seconds = 0.0;
        self.game_over_reason = None;
        self.is_new_record = false;
        self.last_event = None;
        self.assign_next_target(network, spawn_position);
    }

    pub fn update(
        &mut self,
        network: &RoadNetwork,
        input: GameplayFrameInput,
        dt: f32,
    ) -> GameplaySnapshot {
        self.last_event = None;
        let safe_dt = if dt.is_finite() && dt > 0.0 {
            dt.min(0.25)
        } else {
            0.0
        };

        if self.phase == GameplayPhase::Ready {
            self.update_navigation(input.position, input.forward);
            if input.horizontal_speed_mps >= self.config.start_trigger_speed_mps
                || input.throttle > 0.05
            {
                self.phase = GameplayPhase::Active;
                self.last_position = input.position;
                self.last_event = Some(GameplayEvent::Started);
            }
            return self.snapshot();
        }

        if self.phase == GameplayPhase::GameOver {
            self.update_navigation(input.position, input.forward);
            return self.snapshot();
        }

        // Accumulate horizontal distance while ignoring teleport spikes.
        let step_dist = (input.position.x - self.last_position.x)
            .hypot(input.position.z - self.last_position.z);
        if step_dist.is_finite() && step_dist < 25.0 {
            self.distance_meters += step_dist;
        }
        self.last_position = input.position;

        // Countdown timer & rollover grace.
        self.timer_seconds = (self.timer_seconds - safe_dt).max(0.0);
        if input.upside_down {
            self.upside_down_seconds += safe_dt;
        } else {
            self.upside_down_seconds = 0.0;
        }

        self.update_navigation(input.position, input.forward);

        // Delivery checkpoint arrival.
        if let Some(target_seg_id) = self.current_target.as_ref().map(|t| t.segment_id) {
            if self.target_distance_meters <= self.config.checkpoint_radius_meters
                && self.timer_seconds > 0.0
            {
                self.deliveries_completed += 1;
                let time_bonus =
                    (self.timer_seconds * self.config.time_bonus_per_second).round() as u64;
                self.delivery_bonus_points += self.config.delivery_base_score + time_bonus;
                self.timer_seconds = (self.timer_seconds + self.config.delivery_bonus_seconds)
                    .min(self.config.max_timer_seconds);
                self.visited_segments.insert(target_seg_id);
                self.assign_next_target(network, input.position);
                self.update_navigation(input.position, input.forward);
                self.last_event = Some(GameplayEvent::DeliveryCompleted);
            }
        }

        if self.timer_seconds <= 0.0 {
            self.enter_game_over(network.seed, GameOverReason::TimeExpired);
        } else if self.upside_down_seconds >= self.config.upside_down_grace_seconds {
            self.enter_game_over(network.seed, GameOverReason::RolledOver);
        }

        self.snapshot()
    }

    pub fn snapshot(&self) -> GameplaySnapshot {
        let score = self.score();
        let saved_best = self.save_system.data().best_score;
        GameplaySnapshot {
            phase: self.phase,
            timer_seconds: self.timer_seconds,
            distance_meters: self.distance_meters,
            score,
            deliveries_completed: self.deliveries_completed,
            best_score: saved_best.max(score),
            is_new_record: self.is_new_record,
            target_label: self
                .current_target
                .as_ref()
                .map(|t| t.label)
                .unwrap_or("Sin destino"),
            target_distance_meters: self.target_distance_meters,
            target_bearing_rad: self.target_bearing_rad,
            upside_down_warning: self.phase == GameplayPhase::Active
                && self.upside_down_seconds > 0.5,
            game_over_reason: self.game_over_reason,
            last_event: self.last_event,
        }
    }

    fn assign_next_target(&mut self, network: &RoadNetwork, from: Vec3) {
        self.visited_segments.insert(network.origin_id);
        self.current_target = select_next_delivery_target(
            network,
            from,
            &self.visited_segments,
            self.deliveries_completed + 1,
            self.config.min_delivery_distance_meters,
            self.config.max_delivery_distance_meters,
        );
        self.target_distance_meters = self
            .current_target
            .as_ref()
            .map(|t| (t.position.x - from.x).hypot(t.position.z - from.z))
            .unwrap_or(0.0);
    }

    fn update_navigation(&mut self, position: Vec3, forward: Vec3) {
        let Some(target) = &self.current_target else {
            self.target_distance_meters = 0.0;
            self.target_bearing_rad = 0.0;
            return;
        };
        let dx = target.position.x - position.x;
        let dz = target.position.z - position.z;
        self.target_distance_meters = dx.hypot(dz);

        let f_len = forward.x.hypot(forward.z);
        if f_len < 1e-5 || self.target_distance_meters < 1e-5 {
            self.target_bearing_rad = 0.0;
            return;
        }
        let fx = forward.x / f_len;
        let fz = forward.z / f_len;
        let tx = dx / self.target_distance_meters;
        let tz = dz / self.target_distance_meters;

        // Right-handed Y-up: right = (-fz, fx). dot(forward, target) = cos, dot(right, target) = sin.
        let cos = fx * tx + fz * tz;
        let sin = -fz * tx + fx * tz;
        self.target_bearing_rad = sin.atan2(cos);
    }

    fn enter_game_over(&mut self, seed: u32, reason: GameOverReason) {
        self.phase = GameplayPhase::GameOver;
        self.game_over_reason = Some(reason);
        self.last_event = Some(GameplayEvent::GameOver);
        let score = self.score();
        let res = self.save_system.record_run(RunSummary {
            score,
            distance_meters: self.distance_meters,
            deliveries: self.deliveries_completed,
            seed,
        });
        self.is_new_record = res.is_new_best_score && score > 0;
    }
}

pub fn format_timer(seconds: f32) -> String {
    let safe = if seconds.is_finite() && seconds > 0.0 {
        seconds.ceil() as u32
    } else {
        0
    };
    format!("{:02}:{:02}", safe / 60, safe % 60)
}

pub fn bearing_to_compass(bearing_rad: f32) -> &'static str {
    const ARROWS: [&str; 8] = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
    if !bearing_rad.is_finite() {
        return "N";
    }
    let tau = std::f32::consts::TAU;
    let norm = ((bearing_rad % tau) + tau) % tau;
    let idx = ((norm / (std::f32::consts::FRAC_PI_4)).round() as usize) % 8;
    ARROWS[idx]
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::ProceduralRoadConfig;
    use crate::road::generate_road_network;
    use std::fs;

    fn temp_save(name: &str) -> SaveSystem {
        let p = std::env::temp_dir().join(format!(
            "nightdrive_gp_{}_{}.json",
            std::process::id(),
            name
        ));
        let _ = fs::remove_file(&p);
        SaveSystem::open(p)
    }

    #[test]
    fn stays_ready_until_driven_then_scores_and_completes_delivery() {
        let net = generate_road_network(&ProceduralRoadConfig {
            seed: 303,
            max_segments: 45,
            ..Default::default()
        });
        let spawn = Vec3::new(0.0, 1.35, 5.0);
        let save = temp_save("delivery");
        let save_path = save.path().to_path_buf();
        let mut ctrl = GameplayController::new(&net, spawn, save, GameplayConfig::default());

        let idle = ctrl.update(
            &net,
            GameplayFrameInput {
                position: spawn,
                forward: Vec3::NEG_Z,
                horizontal_speed_mps: 0.0,
                throttle: 0.0,
                upside_down: false,
            },
            0.2,
        );
        assert_eq!(idle.phase, GameplayPhase::Ready);

        // Start driving.
        let started = ctrl.update(
            &net,
            GameplayFrameInput {
                position: spawn,
                forward: Vec3::NEG_Z,
                horizontal_speed_mps: 2.0,
                throttle: 0.8,
                upside_down: false,
            },
            0.1,
        );
        assert_eq!(started.phase, GameplayPhase::Active);
        assert_eq!(started.last_event, Some(GameplayEvent::Started));

        // Drive 12m forward along -Z.
        let mid = ctrl.update(
            &net,
            GameplayFrameInput {
                position: Vec3::new(0.0, 1.35, -7.0),
                forward: Vec3::NEG_Z,
                horizontal_speed_mps: 12.0,
                throttle: 1.0,
                upside_down: false,
            },
            0.2,
        );
        assert!((mid.distance_meters - 12.0).abs() < 1e-3);
        assert_eq!(mid.score, 12);

        // Arrive at checkpoint.
        let target_pos = ctrl.current_target().unwrap().position;
        let done = ctrl.update(
            &net,
            GameplayFrameInput {
                position: target_pos,
                forward: Vec3::NEG_Z,
                horizontal_speed_mps: 8.0,
                throttle: 0.5,
                upside_down: false,
            },
            0.2,
        );
        assert_eq!(done.last_event, Some(GameplayEvent::DeliveryCompleted));
        assert_eq!(done.deliveries_completed, 1);
        assert!(done.score > 500);

        let _ = fs::remove_file(save_path);
    }

    #[test]
    fn enters_gameover_on_timeout_and_persists_best_score() {
        let net = generate_road_network(&ProceduralRoadConfig {
            seed: 505,
            max_segments: 40,
            ..Default::default()
        });
        let spawn = Vec3::new(0.0, 1.35, 5.0);
        let save = temp_save("timeout");
        let save_path = save.path().to_path_buf();
        let cfg = GameplayConfig {
            initial_timer_seconds: 0.3,
            ..Default::default()
        };
        let mut ctrl = GameplayController::new(&net, spawn, save, cfg);
        ctrl.update(
            &net,
            GameplayFrameInput {
                position: spawn,
                forward: Vec3::NEG_Z,
                horizontal_speed_mps: 4.0,
                throttle: 1.0,
                upside_down: false,
            },
            0.1,
        );
        ctrl.update(
            &net,
            GameplayFrameInput {
                position: Vec3::new(0.0, 1.35, -10.0),
                forward: Vec3::NEG_Z,
                horizontal_speed_mps: 10.0,
                throttle: 1.0,
                upside_down: false,
            },
            0.2,
        );
        let over = ctrl.update(
            &net,
            GameplayFrameInput {
                position: Vec3::new(0.0, 1.35, -15.0),
                forward: Vec3::NEG_Z,
                horizontal_speed_mps: 8.0,
                throttle: 0.0,
                upside_down: false,
            },
            0.2,
        );
        assert_eq!(over.phase, GameplayPhase::GameOver);
        assert_eq!(over.game_over_reason, Some(GameOverReason::TimeExpired));
        assert!(over.is_new_record);
        assert_eq!(over.best_score, over.score);

        ctrl.reset_run(&net, spawn);
        let reset = ctrl.snapshot();
        assert_eq!(reset.phase, GameplayPhase::Ready);
        assert_eq!(reset.best_score, over.score);

        let _ = fs::remove_file(save_path);
    }
}
