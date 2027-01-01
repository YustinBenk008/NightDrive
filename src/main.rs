#![allow(clippy::too_many_arguments, clippy::type_complexity)]

use bevy::prelude::*;
use bevy::window::{CursorGrabMode, PrimaryWindow, WindowResolution};

use nightdrive::audio::{
    handle_audio_mute_input, spawn_audio_loops, update_audio_loops, AmbientAudioLoop,
    AudioControlState, EngineAudioLoop, RoadAudioLoop, WindAudioLoop,
};
use nightdrive::config::{GameplayConfig, ProceduralRoadConfig, VehicleConfig};
use nightdrive::gameplay::{
    GameplayController, GameplayEvent, GameplayFrameInput, GameplayPhase, GameplaySnapshot,
};
use nightdrive::persistence::SaveSystem;
use nightdrive::physics::{PhysicsWorld, VehicleController, VehicleInput, PHYSICS_DT};
use nightdrive::road::{generate_road_network, RoadNetwork};
use nightdrive::scene::{
    handle_camera_controls, spawn_camera, spawn_fogbound_world, spawn_vehicle_visuals,
    CabinInteriorRoot, CameraMode, CameraRigState, DeliveryBeaconRing, DeliveryBeaconRoot,
    ExteriorBodyRoot, ForestChunk, GroundPlane, MainCamera, SkyAnchor, SpeedNeedlePivot,
    SteeringWheelPivot, TachNeedlePivot, VehicleVisualRoot, WheelVisualMesh,
};
use nightdrive::ui::{spawn_fogbound_ui, sync_ui, RestartButton, UiEntities, UiFlags};

#[derive(Resource)]
struct SimulationState {
    network: RoadNetwork,
    physics: PhysicsWorld,
    vehicle: VehicleController,
    gameplay: GameplayController,
    last_snapshot: GameplaySnapshot,
    accumulator: f32,
    prev_pos: Vec3,
    prev_rot: Quat,
    render_pos: Vec3,
    render_rot: Quat,
    ground_center: Vec2,
    smooth_wheel_deg: f32,
    smooth_speed_needle: f32,
    smooth_tach_needle: f32,
}

fn setup_game(
    mut commands: Commands,
    mut meshes: ResMut<Assets<Mesh>>,
    mut materials: ResMut<Assets<StandardMaterial>>,
    mut images: ResMut<Assets<Image>>,
    asset_server: Res<AssetServer>,
) {
    let road_cfg = ProceduralRoadConfig::default();
    let vehicle_cfg = VehicleConfig::default();
    let gameplay_cfg = GameplayConfig::default();

    let network = generate_road_network(&road_cfg);
    let mut physics = PhysicsWorld::new(&network);
    let vehicle = VehicleController::spawn(&mut physics, vehicle_cfg.clone());
    let save_system = SaveSystem::open_default();
    let gameplay = GameplayController::new(
        &network,
        vehicle_cfg.spawn_position,
        save_system,
        gameplay_cfg,
    );
    let initial_target = gameplay.current_target().map(|t| t.position);
    let last_snapshot = gameplay.snapshot();
    let spawn_pos = vehicle_cfg.spawn_position;

    spawn_fogbound_world(
        &mut commands,
        &mut meshes,
        &mut materials,
        &mut images,
        &network,
        initial_target,
    );
    spawn_vehicle_visuals(
        &mut commands,
        &mut meshes,
        &mut materials,
        &mut images,
        &vehicle_cfg,
    );
    spawn_camera(&mut commands);
    spawn_audio_loops(&mut commands, &asset_server);
    spawn_fogbound_ui(&mut commands);

    commands.insert_resource(SimulationState {
        network,
        physics,
        vehicle,
        gameplay,
        last_snapshot,
        accumulator: 0.0,
        prev_pos: spawn_pos,
        prev_rot: Quat::IDENTITY,
        render_pos: spawn_pos,
        render_rot: Quat::IDENTITY,
        ground_center: Vec2::ZERO,
        smooth_wheel_deg: 0.0,
        smooth_speed_needle: 0.0,
        smooth_tach_needle: 0.0,
    });
}

fn physics_and_gameplay_system(
    time: Res<Time>,
    keys: Res<ButtonInput<KeyCode>>,
    mut sim: ResMut<SimulationState>,
    mut rig: ResMut<CameraRigState>,
    mut ui_flags: ResMut<UiFlags>,
    mut windows: Query<&mut Window, With<PrimaryWindow>>,
    mut ground_q: Query<&mut Transform, With<GroundPlane>>,
    mut beacon_q: Query<
        (&mut Transform, &mut Visibility),
        (With<DeliveryBeaconRoot>, Without<GroundPlane>),
    >,
) {
    let dt = time.delta_secs().min(0.08);
    rig.elapsed += dt;

    if keys.just_pressed(KeyCode::F1) {
        ui_flags.show_debug = !ui_flags.show_debug;
    }

    let reset_now = keys.just_pressed(KeyCode::KeyR) || ui_flags.restart_requested;
    if reset_now {
        ui_flags.restart_requested = false;
        let sim_ref = &mut *sim;
        sim_ref.vehicle.reset(&mut sim_ref.physics);
        sim_ref.physics.recenter_ground(0.0, 0.0);
        sim_ref.ground_center = Vec2::ZERO;
        sim_ref.accumulator = 0.0;
        let spawn = sim_ref.vehicle.config.spawn_position;
        sim_ref.prev_pos = spawn;
        sim_ref.prev_rot = Quat::IDENTITY;
        sim_ref.render_pos = spawn;
        sim_ref.render_rot = Quat::IDENTITY;
        sim_ref.gameplay.reset_run(&sim_ref.network, spawn);
        sim_ref.last_snapshot = sim_ref.gameplay.snapshot();
        if let Ok((mut b_tf, mut b_vis)) = beacon_q.get_single_mut() {
            if let Some(target) = sim_ref.gameplay.current_target() {
                b_tf.translation = target.position;
                *b_vis = Visibility::Visible;
            }
        }
    }

    let is_gameover = sim.gameplay.phase() == GameplayPhase::GameOver;
    let raw_input = if is_gameover {
        VehicleInput {
            throttle: 0.0,
            brake: 1.0,
            steering: 0.0,
            handbrake: true,
        }
    } else {
        let throttle = if keys.pressed(KeyCode::KeyW) || keys.pressed(KeyCode::ArrowUp) {
            1.0
        } else {
            0.0
        };
        let brake = if keys.pressed(KeyCode::KeyS) || keys.pressed(KeyCode::ArrowDown) {
            1.0
        } else {
            0.0
        };
        let left = keys.pressed(KeyCode::KeyA) || keys.pressed(KeyCode::ArrowLeft);
        let right = keys.pressed(KeyCode::KeyD) || keys.pressed(KeyCode::ArrowRight);
        let steering = (if right { 1.0 } else { 0.0 }) - (if left { 1.0 } else { 0.0 });
        VehicleInput {
            throttle,
            brake,
            steering,
            handbrake: keys.pressed(KeyCode::Space),
        }
    };

    // Fixed 120 Hz Rapier3D stepping + smooth render-frame interpolation
    // eliminates frame-pacing jitter on 60/120/144/240 Hz Linux monitors.
    sim.accumulator = (sim.accumulator + dt).min(PHYSICS_DT * 8.0);
    while sim.accumulator >= PHYSICS_DT {
        let sim_ref = &mut *sim;
        sim_ref.prev_pos = sim_ref.vehicle.telemetry().position;
        sim_ref.prev_rot = sim_ref.vehicle.telemetry().rotation;
        sim_ref
            .vehicle
            .step(&mut sim_ref.physics, raw_input, PHYSICS_DT);
        sim_ref.physics.step();
        sim_ref.vehicle.sync_from_world(&sim_ref.physics);
        sim_ref.accumulator -= PHYSICS_DT;
    }

    let interp_alpha = (sim.accumulator / PHYSICS_DT).clamp(0.0, 1.0);
    let telemetry = *sim.vehicle.telemetry();
    sim.render_pos = sim.prev_pos.lerp(telemetry.position, interp_alpha);
    sim.render_rot = sim.prev_rot.slerp(telemetry.rotation, interp_alpha);

    if Vec2::new(telemetry.position.x, telemetry.position.z).distance(sim.ground_center) > 120.0 {
        sim.ground_center = Vec2::new(telemetry.position.x, telemetry.position.z);
        sim.physics
            .recenter_ground(telemetry.position.x, telemetry.position.z);
        if let Ok(mut g_tf) = ground_q.get_single_mut() {
            g_tf.translation.x = telemetry.position.x;
            g_tf.translation.z = telemetry.position.z;
        }
    }

    if !reset_now {
        let forward = telemetry.rotation * Vec3::NEG_Z;
        let sim_ref = &mut *sim;
        let snap = sim_ref.gameplay.update(
            &sim_ref.network,
            GameplayFrameInput {
                position: telemetry.position,
                forward,
                horizontal_speed_mps: telemetry.horizontal_speed_mps,
                throttle: raw_input.throttle,
                upside_down: telemetry.upside_down,
            },
            dt,
        );
        if snap.last_event == Some(GameplayEvent::DeliveryCompleted) {
            if let Ok((mut b_tf, mut b_vis)) = beacon_q.get_single_mut() {
                if let Some(target) = sim_ref.gameplay.current_target() {
                    b_tf.translation = target.position;
                    *b_vis = Visibility::Visible;
                }
            }
        }
        if snap.last_event == Some(GameplayEvent::GameOver) {
            if let Ok(mut win) = windows.get_single_mut() {
                win.cursor_options.grab_mode = CursorGrabMode::None;
                win.cursor_options.visible = true;
            }
        }
        sim_ref.last_snapshot = snap;
    }
}

/// Toggles distant road-segment giant-forest chunks outside fog distance so
/// every meter of the highway stays densely wooded at rock-solid FPS.
fn sync_forest_chunks_system(
    sim: Res<SimulationState>,
    mut chunks_q: Query<(&ForestChunk, &mut Visibility)>,
) {
    let pos = sim.render_pos;
    let max_vis_dist = 310.0_f32;
    for (chunk, mut vis) in chunks_q.iter_mut() {
        let dx = chunk.center.x - pos.x;
        let dz = chunk.center.z - pos.z;
        let limit = max_vis_dist + chunk.radius;
        let visible = dx * dx + dz * dz <= limit * limit;
        let target = if visible {
            Visibility::Visible
        } else {
            Visibility::Hidden
        };
        if *vis != target {
            *vis = target;
        }
    }
}

#[allow(clippy::type_complexity)]
fn sync_vehicle_and_scene_visuals_system(
    time: Res<Time>,
    mut sim: ResMut<SimulationState>,
    rig: Res<CameraRigState>,
    mut vehicle_root_q: Query<&mut Transform, With<VehicleVisualRoot>>,
    mut sky_q: Query<&mut Transform, (With<SkyAnchor>, Without<VehicleVisualRoot>)>,
    mut beacon_ring_q: Query<
        &mut Transform,
        (
            With<DeliveryBeaconRing>,
            Without<VehicleVisualRoot>,
            Without<SkyAnchor>,
        ),
    >,
    mut exterior_vis_q: Query<&mut Visibility, With<ExteriorBodyRoot>>,
    mut cabin_vis_q: Query<&mut Visibility, (With<CabinInteriorRoot>, Without<ExteriorBodyRoot>)>,
    mut wheel_piv_q: Query<
        &mut Transform,
        (
            With<SteeringWheelPivot>,
            Without<VehicleVisualRoot>,
            Without<SkyAnchor>,
            Without<DeliveryBeaconRing>,
        ),
    >,
    mut speed_needle_q: Query<
        &mut Transform,
        (
            With<SpeedNeedlePivot>,
            Without<VehicleVisualRoot>,
            Without<SkyAnchor>,
            Without<DeliveryBeaconRing>,
            Without<SteeringWheelPivot>,
        ),
    >,
    mut tach_needle_q: Query<
        &mut Transform,
        (
            With<TachNeedlePivot>,
            Without<VehicleVisualRoot>,
            Without<SkyAnchor>,
            Without<DeliveryBeaconRing>,
            Without<SteeringWheelPivot>,
            Without<SpeedNeedlePivot>,
        ),
    >,
    mut wheel_meshes_q: Query<
        (&WheelVisualMesh, &mut Transform),
        (
            Without<VehicleVisualRoot>,
            Without<SkyAnchor>,
            Without<DeliveryBeaconRing>,
            Without<SteeringWheelPivot>,
            Without<SpeedNeedlePivot>,
            Without<TachNeedlePivot>,
        ),
    >,
) {
    let dt = time.delta_secs().min(0.1);
    let telemetry = *sim.vehicle.telemetry();
    let render_pos = sim.render_pos;
    let render_rot = sim.render_rot;

    if let Ok(mut v_tf) = vehicle_root_q.get_single_mut() {
        v_tf.translation = render_pos;
        v_tf.rotation = render_rot;
    }
    if let Ok(mut sky_tf) = sky_q.get_single_mut() {
        sky_tf.translation.x = render_pos.x;
        sky_tf.translation.z = render_pos.z;
    }
    if let Ok(mut ring_tf) = beacon_ring_q.get_single_mut() {
        let pulse = 1.0 + 0.08 * (rig.elapsed * 3.2).sin();
        ring_tf.scale = Vec3::new(pulse, 1.0, pulse);
    }

    let is_driver = rig.mode == CameraMode::Driver;
    if let Ok(mut vis) = cabin_vis_q.get_single_mut() {
        *vis = if is_driver {
            Visibility::Visible
        } else {
            Visibility::Hidden
        };
    }
    if let Ok(mut vis) = exterior_vis_q.get_single_mut() {
        *vis = if is_driver {
            Visibility::Hidden
        } else {
            Visibility::Visible
        };
    }

    let alpha = 1.0 - (-12.0 * dt).exp();
    let target_wheel_deg = (telemetry.steer_angle_rad.to_degrees() * 14.0).clamp(-420.0, 420.0);
    sim.smooth_wheel_deg += (target_wheel_deg - sim.smooth_wheel_deg) * alpha;
    if let Ok(mut w_tf) = wheel_piv_q.get_single_mut() {
        w_tf.rotation = Quat::from_rotation_z(-sim.smooth_wheel_deg.to_radians());
    }

    let speed_ratio = (telemetry.speed_kph / 200.0).clamp(0.0, 1.0);
    let target_speed_angle = 120.0_f32.to_radians() - speed_ratio * 240.0_f32.to_radians();
    sim.smooth_speed_needle += (target_speed_angle - sim.smooth_speed_needle) * alpha;
    if let Ok(mut s_tf) = speed_needle_q.get_single_mut() {
        s_tf.rotation = Quat::from_rotation_z(sim.smooth_speed_needle);
    }

    let tach_ratio = (telemetry.estimated_rpm / 7_000.0).clamp(0.0, 1.0);
    let target_tach_angle = 120.0_f32.to_radians() - tach_ratio * 240.0_f32.to_radians();
    sim.smooth_tach_needle += (target_tach_angle - sim.smooth_tach_needle) * alpha;
    if let Ok(mut t_tf) = tach_needle_q.get_single_mut() {
        t_tf.rotation = Quat::from_rotation_z(sim.smooth_tach_needle);
    }

    for (wheel_mesh, mut w_tf) in wheel_meshes_q.iter_mut() {
        if let (Some(spec), Some(ws)) = (
            sim.vehicle.config.wheels.get(wheel_mesh.index),
            telemetry.wheels.get(wheel_mesh.index),
        ) {
            w_tf.translation = spec.anchor + Vec3::new(0.0, -ws.suspension_length, 0.0);
            w_tf.rotation = Quat::from_rotation_y(-ws.steer_angle_rad)
                * Quat::from_rotation_z(std::f32::consts::FRAC_PI_2);
        }
    }
}

fn sync_camera_system(
    time: Res<Time>,
    sim: Res<SimulationState>,
    mut rig: ResMut<CameraRigState>,
    mut camera_q: Query<&mut Transform, With<MainCamera>>,
) {
    let dt = time.delta_secs().min(0.1);
    let alpha = 1.0 - (-10.0 * dt).exp();
    let telemetry = *sim.vehicle.telemetry();
    let render_pos = sim.render_pos;
    let render_rot = sim.render_rot;

    let Ok(mut cam_tf) = camera_q.get_single_mut() else {
        return;
    };

    match rig.mode {
        CameraMode::Driver => {
            let target_pitch = if rig.reduced_motion {
                0.0
            } else {
                (-telemetry.longitudinal_accel * 0.0016).clamp(-0.028, 0.028)
            };
            let target_roll = if rig.reduced_motion {
                0.0
            } else {
                (-telemetry.steer_angle_rad * (telemetry.horizontal_speed_mps / 28.0) * 0.035)
                    .clamp(-0.032, 0.032)
            };
            rig.smooth_pitch += (target_pitch - rig.smooth_pitch) * alpha;
            rig.smooth_roll += (target_roll - rig.smooth_roll) * alpha;

            let vib = if rig.vibration_enabled
                && !rig.reduced_motion
                && telemetry.horizontal_speed_mps > 3.0
            {
                let amp = ((telemetry.horizontal_speed_mps - 3.0) / 38.0).clamp(0.0, 1.0) * 0.0022;
                Vec3::new(
                    (rig.elapsed * 22.0).sin() * amp * 0.5,
                    (rig.elapsed * 28.0).cos() * amp,
                    0.0,
                )
            } else {
                Vec3::ZERO
            };

            let eye_local = Vec3::new(-0.32, 0.85, -0.44) + vib;
            cam_tf.translation = render_pos + render_rot * eye_local;
            let head_rot = Quat::from_euler(
                EulerRot::YXZ,
                rig.head_yaw,
                rig.head_pitch + rig.smooth_pitch,
                rig.smooth_roll,
            );
            cam_tf.rotation = render_rot * head_rot;
        }
        CameraMode::Chase => {
            // Level yaw-only chase rig prevents road micro-bumps from tilting the camera.
            let fwd = render_rot * Vec3::NEG_Z;
            let flat_fwd = Vec3::new(fwd.x, 0.0, fwd.z).normalize_or_zero();
            let heading = if flat_fwd.length_squared() > 1e-4 {
                Quat::from_rotation_y((-flat_fwd.x).atan2(-flat_fwd.z))
            } else {
                Quat::IDENTITY
            };
            let desired = render_pos + heading * Vec3::new(0.0, 2.55, 6.6);
            let chase_alpha = 1.0 - (-9.5 * dt).exp();
            rig.chase_pos = rig.chase_pos.lerp(desired, chase_alpha);
            let look_at = render_pos + heading * Vec3::new(0.0, 1.15, -7.0);
            cam_tf.translation = rig.chase_pos;
            cam_tf.look_at(look_at, Vec3::Y);
        }
    }
}

#[allow(clippy::type_complexity)]
fn sync_audio_system(
    sim: Res<SimulationState>,
    audio_state: Res<AudioControlState>,
    mut engine_audio_q: Query<&AudioSink, With<EngineAudioLoop>>,
    mut road_audio_q: Query<&AudioSink, (With<RoadAudioLoop>, Without<EngineAudioLoop>)>,
    mut wind_audio_q: Query<
        &AudioSink,
        (
            With<WindAudioLoop>,
            Without<EngineAudioLoop>,
            Without<RoadAudioLoop>,
        ),
    >,
    mut ambient_audio_q: Query<
        &AudioSink,
        (
            With<AmbientAudioLoop>,
            Without<EngineAudioLoop>,
            Without<RoadAudioLoop>,
            Without<WindAudioLoop>,
        ),
    >,
) {
    let t = sim.vehicle.telemetry();
    update_audio_loops(
        audio_state,
        t.horizontal_speed_mps,
        t.estimated_rpm,
        t.grounded,
        &mut engine_audio_q,
        &mut road_audio_q,
        &mut wind_audio_q,
        &mut ambient_audio_q,
    );
}

fn sync_ui_system(
    sim: Res<SimulationState>,
    rig: Res<CameraRigState>,
    audio_state: Res<AudioControlState>,
    entities: Res<UiEntities>,
    mut flags: ResMut<UiFlags>,
    mut nodes: Query<&mut Node>,
    mut texts: Query<(&mut Text, &mut TextColor)>,
    restart_btns: Query<&Interaction, (Changed<Interaction>, With<RestartButton>)>,
) {
    sync_ui(
        &entities,
        &sim.last_snapshot,
        sim.vehicle.telemetry(),
        rig.mode,
        audio_state.muted,
        rig.elapsed,
        &mut flags,
        &mut nodes,
        &mut texts,
        &restart_btns,
    );
}

fn main() {
    App::new()
        .insert_resource(ClearColor(Color::srgb(0.08, 0.12, 0.19)))
        .insert_resource(AmbientLight {
            color: Color::srgb(0.38, 0.48, 0.66),
            brightness: 265.0,
        })
        .init_resource::<CameraRigState>()
        .init_resource::<AudioControlState>()
        .init_resource::<UiFlags>()
        .add_plugins(DefaultPlugins.set(WindowPlugin {
            primary_window: Some(Window {
                title: "NightDrive — Fogbound Midnight (Native Linux)".to_string(),
                resolution: WindowResolution::new(1280.0, 720.0),
                ..default()
            }),
            ..default()
        }))
        .add_systems(Startup, setup_game)
        .add_systems(
            Update,
            (
                handle_camera_controls,
                handle_audio_mute_input,
                physics_and_gameplay_system,
                sync_forest_chunks_system,
                sync_vehicle_and_scene_visuals_system,
                sync_camera_system,
                sync_audio_system,
                sync_ui_system,
            )
                .chain(),
        )
        .run();
}
