use bevy::prelude::*;
use bevy::render::render_asset::RenderAssetUsages;
use bevy::render::render_resource::{Extent3d, TextureDimension, TextureFormat};

use crate::config::VehicleConfig;

#[derive(Component)]
pub struct VehicleVisualRoot;

#[derive(Component)]
pub struct ExteriorBodyRoot;

#[derive(Component)]
pub struct CabinInteriorRoot;

#[derive(Component)]
pub struct SteeringWheelPivot;

#[derive(Component)]
pub struct SpeedNeedlePivot;

#[derive(Component)]
pub struct TachNeedlePivot;

#[derive(Component)]
pub struct WheelVisualMesh {
    pub index: usize,
}

/// Generates a crisp backlit 1980s analog instrument dial RGBA texture in pure Rust.
fn build_dial_texture(is_tachometer: bool) -> Image {
    let size = 256usize;
    let mut data = vec![0u8; size * size * 4];
    let c = (size as f32) * 0.5;

    for y in 0..size {
        for x in 0..size {
            let dx = x as f32 + 0.5 - c;
            let dy = y as f32 + 0.5 - c;
            let dist = dx.hypot(dy);
            let idx = (y * size + x) * 4;
            if dist > 124.0 {
                data[idx + 3] = 0;
                continue;
            }

            // Dark matte circular dial well + subtle silver rim
            let mut r = 10.0_f32;
            let mut g = 14.0_f32;
            let mut b = 22.0_f32;
            if dist > 116.0 && dist <= 121.0 {
                r = 145.0;
                g = 165.0;
                b = 195.0;
            } else if dist < 12.0 {
                r = 26.0;
                g = 34.0;
                b = 48.0;
            }

            // Radial tick marks sweeping 240 deg from 7-o'clock (150 deg) clockwise to 5-o'clock (30 deg).
            let mut angle = dy.atan2(dx); // -PI..PI, 0 = +X, +PI/2 = +Y (down)
            if angle < 0.0 {
                angle += std::f32::consts::TAU;
            }
            let start = 150.0_f32.to_radians();
            let total = 240.0_f32.to_radians();
            let mut rel = angle - start;
            if rel < 0.0 {
                rel += std::f32::consts::TAU;
            }
            if rel <= total + 0.02 && (84.0..=111.0).contains(&dist) {
                let ratio = (rel / total).clamp(0.0, 1.0);
                let major_divs = if is_tachometer { 7.0 } else { 5.0 };
                let tick_pos = ratio * major_divs * 4.0;
                let nearest = tick_pos.round();
                let dist_to_tick = (tick_pos - nearest).abs();
                let is_major = (nearest as i32) % 4 == 0;
                let half_w = if is_major { 0.14 } else { 0.075 };
                let inner_r = if is_major { 85.0 } else { 96.0 };

                if dist_to_tick < half_w && dist >= inner_r {
                    let is_red = is_tachometer && ratio >= 0.82;
                    if is_red {
                        r = 235.0;
                        g = 86.0;
                        b = 72.0;
                    } else if is_major {
                        r = 224.0;
                        g = 236.0;
                        b = 250.0;
                    } else {
                        r = 150.0;
                        g = 172.0;
                        b = 202.0;
                    }
                }
            }

            data[idx] = r as u8;
            data[idx + 1] = g as u8;
            data[idx + 2] = b as u8;
            data[idx + 3] = 255;
        }
    }

    Image::new(
        Extent3d {
            width: size as u32,
            height: size as u32,
            depth_or_array_layers: 1,
        },
        TextureDimension::D2,
        data,
        TextureFormat::Rgba8UnormSrgb,
        RenderAssetUsages::RENDER_WORLD,
    )
}

/// Spawns the vehicle visual hierarchy:
/// - Warm halogen SpotLights projecting forward along `-Z`
/// - Late-1980s burgundy-maroon boxy European hatchback exterior + 4 wheels (Chase view)
/// - Detailed 1980s first-person cabin interior: sculpted dashboard, binnacle,
///   louvered air vents, slanted A-pillars, resting windshield wipers, top-right
///   rearview mirror, dual procedural backlit gauges with live needles, and
///   steering wheel with driver hands gripping 9-and-3 (Driver view).
pub fn spawn_vehicle_visuals(
    commands: &mut Commands,
    meshes: &mut Assets<Mesh>,
    materials: &mut Assets<StandardMaterial>,
    images: &mut Assets<Image>,
    config: &VehicleConfig,
) -> Entity {
    let body_paint = materials.add(StandardMaterial {
        base_color: Color::srgb(0.24, 0.1, 0.1),
        perceptual_roughness: 0.42,
        metallic: 0.18,
        ..default()
    });
    let dash_mat = materials.add(StandardMaterial {
        base_color: Color::srgb(0.055, 0.06, 0.072),
        emissive: LinearRgba::rgb(0.008, 0.01, 0.014),
        perceptual_roughness: 0.85,
        ..default()
    });
    let trim_mat = materials.add(StandardMaterial {
        base_color: Color::srgb(0.035, 0.038, 0.045),
        perceptual_roughness: 0.88,
        ..default()
    });
    let metal_mat = materials.add(StandardMaterial {
        base_color: Color::srgb(0.11, 0.12, 0.14),
        metallic: 0.55,
        perceptual_roughness: 0.38,
        ..default()
    });
    let glass_mat = materials.add(StandardMaterial {
        base_color: Color::srgb(0.06, 0.09, 0.14),
        perceptual_roughness: 0.12,
        metallic: 0.25,
        reflectance: 0.85,
        ..default()
    });
    let hand_mat = materials.add(StandardMaterial {
        base_color: Color::srgb(0.56, 0.42, 0.34),
        emissive: LinearRgba::rgb(0.06, 0.045, 0.038),
        perceptual_roughness: 0.82,
        ..default()
    });
    let sleeve_mat = materials.add(StandardMaterial {
        base_color: Color::srgb(0.06, 0.068, 0.085),
        perceptual_roughness: 0.9,
        ..default()
    });
    let headlight_lens_mat = materials.add(StandardMaterial {
        base_color: Color::srgb(1.0, 0.95, 0.82),
        emissive: LinearRgba::rgb(5.0, 4.4, 3.2),
        unlit: true,
        ..default()
    });
    let taillight_lens_mat = materials.add(StandardMaterial {
        base_color: Color::srgb(1.0, 0.14, 0.1),
        emissive: LinearRgba::rgb(5.5, 0.45, 0.25),
        unlit: true,
        ..default()
    });
    let tail_glow_mat = materials.add(StandardMaterial {
        base_color: Color::srgba(0.9, 0.12, 0.08, 0.2),
        emissive: LinearRgba::rgb(1.6, 0.14, 0.08),
        unlit: true,
        alpha_mode: AlphaMode::Blend,
        ..default()
    });
    let needle_mat = materials.add(StandardMaterial {
        base_color: Color::srgb(0.95, 0.88, 0.72),
        emissive: LinearRgba::rgb(1.8, 1.55, 1.15),
        unlit: true,
        ..default()
    });
    let tire_mat = materials.add(StandardMaterial {
        base_color: Color::srgb(0.045, 0.045, 0.05),
        perceptual_roughness: 0.9,
        ..default()
    });

    let speed_tex = images.add(build_dial_texture(false));
    let tach_tex = images.add(build_dial_texture(true));
    let speed_dial_mat = materials.add(StandardMaterial {
        base_color: Color::WHITE,
        base_color_texture: Some(speed_tex),
        emissive: LinearRgba::rgb(0.85, 0.92, 1.05),
        unlit: true,
        alpha_mode: AlphaMode::Blend,
        ..default()
    });
    let tach_dial_mat = materials.add(StandardMaterial {
        base_color: Color::WHITE,
        base_color_texture: Some(tach_tex),
        emissive: LinearRgba::rgb(0.85, 0.92, 1.05),
        unlit: true,
        alpha_mode: AlphaMode::Blend,
        ..default()
    });

    let half_w = config.width * 0.5;
    let half_h = config.height * 0.5;
    let half_l = config.length * 0.5;

    let wheel_mesh = meshes.add(Cylinder::new(0.34, 0.24));

    let root = commands
        .spawn((
            Transform::from_translation(config.spawn_position),
            Visibility::Visible,
            VehicleVisualRoot,
        ))
        .with_children(|veh| {
            // ── Dual warm halogen SpotLights projecting forward (-Z) ──
            for side in [-0.72_f32, 0.72_f32] {
                veh.spawn((
                    SpotLight {
                        color: Color::srgb(1.0, 0.91, 0.74),
                        intensity: 620_000.0,
                        range: 130.0,
                        outer_angle: 0.76,
                        inner_angle: 0.30,
                        shadows_enabled: false,
                        ..default()
                    },
                    Transform::from_xyz(side, 0.16, -half_l - 0.08)
                        .looking_at(Vec3::new(side * 0.65, -0.75, -34.0), Vec3::Y),
                ));
            }

            // ── Exterior 1980s burgundy-maroon boxy hatchback (Chase mode) ──
            veh.spawn((Transform::default(), Visibility::Hidden, ExteriorBodyRoot))
                .with_children(|ext| {
                    // Lower chassis body
                    ext.spawn((
                        Mesh3d(meshes.add(Cuboid::new(config.width, config.height, config.length))),
                        MeshMaterial3d(body_paint.clone()),
                    ));
                    // Upper hatchback greenhouse
                    ext.spawn((
                        Mesh3d(meshes.add(Cuboid::new(
                            config.width * 0.84,
                            0.62,
                            config.length * 0.54,
                        ))),
                        MeshMaterial3d(body_paint.clone()),
                        Transform::from_xyz(0.0, half_h + 0.28, 0.22),
                    ));
                    // Front & rear dark tinted glass
                    ext.spawn((
                        Mesh3d(meshes.add(Cuboid::new(config.width * 0.78, 0.48, 0.04))),
                        MeshMaterial3d(glass_mat.clone()),
                        Transform::from_xyz(0.0, half_h + 0.27, -half_l * 0.54 + 0.16)
                            .with_rotation(Quat::from_rotation_x(0.32)),
                    ));
                    ext.spawn((
                        Mesh3d(meshes.add(Cuboid::new(config.width * 0.76, 0.46, 0.04))),
                        MeshMaterial3d(glass_mat.clone()),
                        Transform::from_xyz(0.0, half_h + 0.27, half_l * 0.54 + 0.22)
                            .with_rotation(Quat::from_rotation_x(-0.26)),
                    ));
                    for side in [-1.0_f32, 1.0_f32] {
                        ext.spawn((
                            Mesh3d(meshes.add(Cuboid::new(0.03, 0.42, config.length * 0.46))),
                            MeshMaterial3d(glass_mat.clone()),
                            Transform::from_xyz(
                                side * (half_w * 0.84 + 0.005),
                                half_h + 0.29,
                                0.22,
                            ),
                        ));
                    }
                    // Front grille + front/rear bumpers
                    ext.spawn((
                        Mesh3d(meshes.add(Cuboid::new(config.width * 0.56, 0.24, 0.04))),
                        MeshMaterial3d(trim_mat.clone()),
                        Transform::from_xyz(0.0, 0.04, -half_l - 0.015),
                    ));
                    for z_sign in [-1.0_f32, 1.0_f32] {
                        ext.spawn((
                            Mesh3d(meshes.add(Cuboid::new(config.width * 1.02, 0.16, 0.12))),
                            MeshMaterial3d(trim_mat.clone()),
                            Transform::from_xyz(0.0, -half_h + 0.08, z_sign * (half_l + 0.03)),
                        ));
                    }
                    // Rectangular halogen headlights (-Z) & crimson taillights (+Z)
                    for side in [-1.0_f32, 1.0_f32] {
                        ext.spawn((
                            Mesh3d(meshes.add(Cuboid::new(0.34, 0.2, 0.04))),
                            MeshMaterial3d(headlight_lens_mat.clone()),
                            Transform::from_xyz(side * (half_w - 0.24), 0.06, -half_l - 0.018),
                        ));
                        ext.spawn((
                            Mesh3d(meshes.add(Cuboid::new(0.34, 0.16, 0.04))),
                            MeshMaterial3d(taillight_lens_mat.clone()),
                            Transform::from_xyz(side * (half_w - 0.26), 0.08, half_l + 0.018),
                        ));
                    }
                    // Wet-asphalt crimson taillight reflection pool
                    ext.spawn((
                        Mesh3d(meshes.add(Plane3d::default().mesh().size(1.9, 2.8))),
                        MeshMaterial3d(tail_glow_mat),
                        Transform::from_xyz(0.0, -half_h - 0.28, half_l + 1.5),
                    ));
                    // Four wheel cylinders
                    for (i, w) in config.wheels.iter().enumerate() {
                        ext.spawn((
                            Mesh3d(wheel_mesh.clone()),
                            MeshMaterial3d(tire_mat.clone()),
                            Transform::from_translation(w.anchor + Vec3::new(0.0, -0.35, 0.0))
                                .with_rotation(Quat::from_rotation_z(std::f32::consts::FRAC_PI_2)),
                            WheelVisualMesh { index: i },
                        ));
                    }
                });

            // ── First-person 1980s cabin interior (Driver mode, -Z forward!) ──
            veh.spawn((Transform::default(), Visibility::Visible, CabinInteriorRoot))
                .with_children(|cab| {
                    let cluster_x = -0.32_f32;
                    let cluster_y = 0.66_f32;
                    let cluster_z = -1.0_f32;

                    // Main lower dashboard & passenger fascia
                    cab.spawn((
                        Mesh3d(meshes.add(Cuboid::new(1.54, 0.24, 0.34))),
                        MeshMaterial3d(dash_mat.clone()),
                        Transform::from_xyz(0.0, 0.44, cluster_z - 0.08),
                    ));
                    cab.spawn((
                        Mesh3d(meshes.add(Cuboid::new(0.84, 0.24, 0.16))),
                        MeshMaterial3d(dash_mat.clone()),
                        Transform::from_xyz(0.35, 0.61, cluster_z - 0.04),
                    ));
                    // Upper dash decks leaving open cluster bay
                    cab.spawn((
                        Mesh3d(meshes.add(Cuboid::new(0.88, 0.04, 0.36))),
                        MeshMaterial3d(dash_mat.clone()),
                        Transform::from_xyz(0.32, 0.72, cluster_z - 0.1),
                    ));
                    cab.spawn((
                        Mesh3d(meshes.add(Cuboid::new(0.26, 0.04, 0.36))),
                        MeshMaterial3d(dash_mat.clone()),
                        Transform::from_xyz(-0.62, 0.72, cluster_z - 0.1),
                    ));
                    // Instrument binnacle hood & side walls
                    cab.spawn((
                        Mesh3d(meshes.add(Cuboid::new(0.4, 0.026, 0.2))),
                        MeshMaterial3d(dash_mat.clone()),
                        Transform::from_xyz(cluster_x, cluster_y + 0.095, cluster_z - 0.02),
                    ));
                    for side in [-1.0_f32, 1.0_f32] {
                        cab.spawn((
                            Mesh3d(meshes.add(Cuboid::new(0.028, 0.19, 0.19))),
                            MeshMaterial3d(dash_mat.clone()),
                            Transform::from_xyz(
                                cluster_x + side * 0.188,
                                cluster_y + 0.01,
                                cluster_z - 0.02,
                            ),
                        ));
                    }
                    // Louvered 1980s air vents flanking the binnacle
                    for vx in [cluster_x - 0.28, cluster_x + 0.28] {
                        cab.spawn((
                            Mesh3d(meshes.add(Cuboid::new(0.11, 0.072, 0.018))),
                            MeshMaterial3d(trim_mat.clone()),
                            Transform::from_xyz(vx, cluster_y - 0.01, cluster_z + 0.02),
                        ));
                        for s in -1..=1 {
                            cab.spawn((
                                Mesh3d(meshes.add(Cuboid::new(0.096, 0.005, 0.022))),
                                MeshMaterial3d(metal_mat.clone()),
                                Transform::from_xyz(
                                    vx,
                                    cluster_y - 0.01 + s as f32 * 0.018,
                                    cluster_z + 0.024,
                                ),
                            ));
                        }
                    }
                    // Recessed matte cluster backing + dual backlit analog dials facing driver (+Z)
                    cab.spawn((
                        Mesh3d(meshes.add(Cuboid::new(0.34, 0.16, 0.012))),
                        MeshMaterial3d(trim_mat.clone()),
                        Transform::from_xyz(cluster_x, cluster_y, cluster_z - 0.008),
                    ));
                    let dial_mesh = meshes.add(Rectangle::new(0.136, 0.136));
                    let needle_mesh = meshes.add(Cuboid::new(0.0032, 0.05, 0.002));

                    // Left dial: Speedometer
                    cab.spawn((
                        Mesh3d(dial_mesh.clone()),
                        MeshMaterial3d(speed_dial_mat),
                        Transform::from_xyz(-0.41, cluster_y, cluster_z + 0.002),
                    ));
                    cab.spawn((
                        Transform::from_xyz(-0.41, cluster_y, cluster_z + 0.008)
                            .with_rotation(Quat::from_rotation_z(120.0_f32.to_radians())),
                        Visibility::Visible,
                        SpeedNeedlePivot,
                    ))
                    .with_children(|n| {
                        n.spawn((
                            Mesh3d(needle_mesh.clone()),
                            MeshMaterial3d(needle_mat.clone()),
                            Transform::from_xyz(0.0, 0.02, 0.0),
                        ));
                    });

                    // Right dial: Tachometer
                    cab.spawn((
                        Mesh3d(dial_mesh),
                        MeshMaterial3d(tach_dial_mat),
                        Transform::from_xyz(-0.23, cluster_y, cluster_z + 0.002),
                    ));
                    cab.spawn((
                        Transform::from_xyz(-0.23, cluster_y, cluster_z + 0.008)
                            .with_rotation(Quat::from_rotation_z(120.0_f32.to_radians())),
                        Visibility::Visible,
                        TachNeedlePivot,
                    ))
                    .with_children(|n| {
                        n.spawn((
                            Mesh3d(needle_mesh),
                            MeshMaterial3d(needle_mat),
                            Transform::from_xyz(0.0, 0.02, 0.0),
                        ));
                    });

                    // Windshield frame, slanted A-pillars, roof, wipers, rearview mirror, subtle hood
                    cab.spawn((
                        Mesh3d(meshes.add(Cuboid::new(1.48, 0.055, 0.08))),
                        MeshMaterial3d(trim_mat.clone()),
                        Transform::from_xyz(0.0, 1.12, -0.88),
                    ));
                    cab.spawn((
                        Mesh3d(meshes.add(Cuboid::new(1.54, 0.036, 0.08))),
                        MeshMaterial3d(trim_mat.clone()),
                        Transform::from_xyz(0.0, 0.725, cluster_z - 0.24),
                    ));
                    cab.spawn((
                        Mesh3d(meshes.add(Cuboid::new(0.062, 0.54, 0.055))),
                        MeshMaterial3d(trim_mat.clone()),
                        Transform::from_xyz(-0.74, 0.93, -1.03).with_rotation(Quat::from_euler(
                            EulerRot::XYZ,
                            0.56,
                            0.0,
                            -0.14,
                        )),
                    ));
                    cab.spawn((
                        Mesh3d(meshes.add(Cuboid::new(0.062, 0.54, 0.055))),
                        MeshMaterial3d(trim_mat.clone()),
                        Transform::from_xyz(0.74, 0.93, -1.03).with_rotation(Quat::from_euler(
                            EulerRot::XYZ,
                            0.56,
                            0.0,
                            0.14,
                        )),
                    ));
                    cab.spawn((
                        Mesh3d(meshes.add(Cuboid::new(1.46, 0.03, 1.25))),
                        MeshMaterial3d(trim_mat.clone()),
                        Transform::from_xyz(0.0, 1.14, -0.28),
                    ));
                    // Resting windshield wipers
                    cab.spawn((
                        Mesh3d(meshes.add(Cuboid::new(0.46, 0.012, 0.014))),
                        MeshMaterial3d(trim_mat.clone()),
                        Transform::from_xyz(-0.24, 0.752, cluster_z - 0.25)
                            .with_rotation(Quat::from_rotation_z(0.06)),
                    ));
                    cab.spawn((
                        Mesh3d(meshes.add(Cuboid::new(0.44, 0.012, 0.014))),
                        MeshMaterial3d(trim_mat.clone()),
                        Transform::from_xyz(0.24, 0.748, cluster_z - 0.25)
                            .with_rotation(Quat::from_rotation_z(-0.04)),
                    ));
                    // Rearview mirror top-right
                    cab.spawn((
                        Mesh3d(meshes.add(Cuboid::new(0.22, 0.068, 0.02))),
                        MeshMaterial3d(trim_mat.clone()),
                        Transform::from_xyz(0.02, 0.985, -0.86),
                    ));
                    cab.spawn((
                        Mesh3d(meshes.add(Cuboid::new(0.2, 0.054, 0.008))),
                        MeshMaterial3d(glass_mat),
                        Transform::from_xyz(0.02, 0.985, -0.848),
                    ));
                    // Burgundy hood edge peeking below wipers
                    cab.spawn((
                        Mesh3d(meshes.add(Cuboid::new(1.44, 0.05, 1.1))),
                        MeshMaterial3d(body_paint),
                        Transform::from_xyz(0.0, 0.67, -1.72)
                            .with_rotation(Quat::from_rotation_x(-0.04)),
                    ));

                    // ── Steering wheel (XY plane facing driver) + stylized driver hands ──
                    cab.spawn((
                        Transform::from_xyz(-0.32, 0.635, -0.81)
                            .with_rotation(Quat::from_rotation_x(-0.22)),
                        Visibility::Visible,
                    ))
                    .with_children(|tilt| {
                        tilt.spawn((
                            Transform::default(),
                            Visibility::Visible,
                            SteeringWheelPivot,
                        ))
                        .with_children(|wheel| {
                            // Torus lies in XZ by default -> rotate +90 deg X to stand in XY!
                            wheel.spawn((
                                Mesh3d(meshes.add(Torus::new(0.155, 0.178))),
                                MeshMaterial3d(trim_mat.clone()),
                                Transform::from_rotation(Quat::from_rotation_x(
                                    std::f32::consts::FRAC_PI_2,
                                )),
                            ));
                            // Boxy 1980s horn pad
                            wheel.spawn((
                                Mesh3d(meshes.add(Cuboid::new(0.125, 0.072, 0.036))),
                                MeshMaterial3d(dash_mat.clone()),
                                Transform::from_xyz(0.0, -0.015, -0.01),
                            ));
                            // Open-arch lower spokes so both gauges stay unobstructed
                            for (angle, len) in [
                                (-0.22_f32, 0.13_f32),
                                (std::f32::consts::PI + 0.22, 0.13),
                                (-std::f32::consts::FRAC_PI_2, 0.13),
                            ] {
                                wheel.spawn((
                                    Mesh3d(meshes.add(Cuboid::new(0.028, len, 0.018))),
                                    MeshMaterial3d(trim_mat.clone()),
                                    Transform::from_xyz(
                                        angle.cos() * 0.1,
                                        angle.sin() * 0.1 - 0.01,
                                        -0.008,
                                    )
                                    .with_rotation(
                                        Quat::from_rotation_z(angle - std::f32::consts::FRAC_PI_2),
                                    ),
                                ));
                            }
                            // Stylized driver hands gripping 9:45 and 2:15 on the rim
                            for side in [-1.0_f32, 1.0_f32] {
                                wheel.spawn((
                                    Mesh3d(meshes.add(Cuboid::new(0.058, 0.068, 0.048))),
                                    MeshMaterial3d(hand_mat.clone()),
                                    Transform::from_xyz(side * 0.158, 0.062, 0.012)
                                        .with_rotation(Quat::from_rotation_z(side * -0.28)),
                                ));
                                wheel.spawn((
                                    Mesh3d(meshes.add(Cuboid::new(0.024, 0.036, 0.024))),
                                    MeshMaterial3d(hand_mat.clone()),
                                    Transform::from_xyz(side * 0.132, 0.082, 0.02)
                                        .with_rotation(Quat::from_rotation_z(side * 0.45)),
                                ));
                                wheel.spawn((
                                    Mesh3d(meshes.add(Cylinder::new(0.03, 0.22))),
                                    MeshMaterial3d(sleeve_mat.clone()),
                                    Transform::from_xyz(side * 0.205, -0.018, 0.088).with_rotation(
                                        Quat::from_euler(EulerRot::XYZ, -0.68, 0.0, side * 0.36),
                                    ),
                                ));
                            }
                        });
                    });
                });
        })
        .id();

    root
}
