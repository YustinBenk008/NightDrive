use bevy::prelude::*;
use bevy::render::mesh::{Indices, PrimitiveTopology};
use bevy::render::render_asset::RenderAssetUsages;
use bevy::render::render_resource::{Extent3d, TextureDimension, TextureFormat};

use crate::road::{
    compute_tangent, is_on_road, right_normal_xz, sample_bezier, tangent_to_quat, tangent_to_yaw,
    RoadNetwork, RoadSegment, RoadSegmentType, SeededRng, ROAD_THICKNESS,
};

#[derive(Component)]
pub struct SkyAnchor;

#[derive(Component)]
pub struct GroundPlane;

#[derive(Component)]
pub struct DeliveryBeaconRoot;

#[derive(Component)]
pub struct DeliveryBeaconRing;

/// Builds a custom ribbon mesh for a cubic Bézier curve road segment.
fn build_curve_road_mesh(segment: &RoadSegment, samples: usize) -> Mesh {
    let half_w = segment.width * 0.5;
    let mut positions: Vec<[f32; 3]> = Vec::with_capacity((samples + 1) * 2);
    let mut normals: Vec<[f32; 3]> = Vec::with_capacity((samples + 1) * 2);
    let mut uvs: Vec<[f32; 2]> = Vec::with_capacity((samples + 1) * 2);
    let mut indices: Vec<u32> = Vec::with_capacity(samples * 6);

    for i in 0..=samples {
        let t = i as f32 / samples as f32;
        let pt = sample_bezier(&segment.control_points, t);
        let tan = compute_tangent(&segment.control_points, t);
        let right = right_normal_xz(tan);
        let y = pt.y + ROAD_THICKNESS;

        positions.push([pt.x - right.x * half_w, y, pt.z - right.z * half_w]);
        positions.push([pt.x + right.x * half_w, y, pt.z + right.z * half_w]);
        normals.push([0.0, 1.0, 0.0]);
        normals.push([0.0, 1.0, 0.0]);
        uvs.push([0.0, t * 8.0]);
        uvs.push([1.0, t * 8.0]);
    }

    for i in 0..samples {
        let l0 = (i * 2) as u32;
        let r0 = l0 + 1;
        let l1 = l0 + 2;
        let r1 = l0 + 3;
        indices.extend_from_slice(&[l0, r0, r1, l0, r1, l1]);
    }

    let mut mesh = Mesh::new(
        PrimitiveTopology::TriangleList,
        RenderAssetUsages::RENDER_WORLD,
    );
    mesh.insert_attribute(Mesh::ATTRIBUTE_POSITION, positions);
    mesh.insert_attribute(Mesh::ATTRIBUTE_NORMAL, normals);
    mesh.insert_attribute(Mesh::ATTRIBUTE_UV_0, uvs);
    mesh.insert_indices(Indices::U32(indices));
    mesh
}

/// Generates a crisp cratered full moon RGBA texture in pure Rust.
fn build_moon_texture() -> Image {
    let size = 128usize;
    let mut data = vec![0u8; size * size * 4];
    let c = (size as f32) * 0.5;
    let r = c * 0.92;
    let maria: [(f32, f32, f32, f32); 6] = [
        (0.42, 0.38, 0.16, 0.25),
        (0.58, 0.44, 0.14, 0.22),
        (0.48, 0.58, 0.18, 0.19),
        (0.36, 0.54, 0.10, 0.16),
        (0.64, 0.62, 0.11, 0.18),
        (0.52, 0.28, 0.09, 0.15),
    ];

    for y in 0..size {
        for x in 0..size {
            let fx = x as f32 + 0.5;
            let fy = y as f32 + 0.5;
            let dx = fx - c;
            let dy = fy - c;
            let dist = dx.hypot(dy);
            let idx = (y * size + x) * 4;
            if dist > r {
                data[idx + 3] = 0;
                continue;
            }
            let edge = ((r - dist) / 3.0).clamp(0.0, 1.0);
            let limb = 1.0 - (dist / r).powf(2.2) * 0.28;
            let nx = fx / size as f32;
            let ny = fy / size as f32;
            let mut shade = limb;
            for (mx, my, mr, strength) in maria {
                let d = (nx - mx).hypot(ny - my);
                if d < mr {
                    let f = 1.0 - d / mr;
                    shade -= f * f * strength;
                }
            }
            let s = shade.clamp(0.45, 1.0);
            data[idx] = (232.0 * s) as u8;
            data[idx + 1] = (240.0 * s) as u8;
            data[idx + 2] = (255.0 * s) as u8;
            data[idx + 3] = (255.0 * edge) as u8;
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

/// Generates a soft radial moonlight halo RGBA texture.
fn build_moon_halo_texture() -> Image {
    let size = 128usize;
    let mut data = vec![0u8; size * size * 4];
    let c = (size as f32) * 0.5;
    for y in 0..size {
        for x in 0..size {
            let d = ((x as f32 + 0.5 - c).hypot(y as f32 + 0.5 - c) / c).clamp(0.0, 1.0);
            let alpha = (1.0 - d).powf(2.6) * 0.55;
            let idx = (y * size + x) * 4;
            data[idx] = 175;
            data[idx + 1] = 205;
            data[idx + 2] = 248;
            data[idx + 3] = (alpha * 255.0) as u8;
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

/// Spawns the complete Fogbound Midnight 3D world: cold moonlight, wet asphalt
/// road network with white dashes & edge lines, cratered full moon + halo,
/// layered dark pine forest, wooden utility poles + power lines, reflective
/// delineator posts, guardrails, eerie roadside silhouette, and 3D delivery beacon.
pub fn spawn_fogbound_world(
    commands: &mut Commands,
    meshes: &mut Assets<Mesh>,
    materials: &mut Assets<StandardMaterial>,
    images: &mut Assets<Image>,
    network: &RoadNetwork,
    initial_target: Option<Vec3>,
) {
    // ── Cold moonlit directional light ──
    commands.spawn((
        DirectionalLight {
            color: Color::srgb(0.66, 0.78, 0.96),
            illuminance: 1_900.0,
            shadows_enabled: false,
            ..default()
        },
        Transform::from_xyz(30.0, 90.0, -120.0).looking_at(Vec3::ZERO, Vec3::Y),
    ));

    // ── Sky anchor (follows vehicle XZ so moon stays serenely on the horizon) ──
    let moon_tex = images.add(build_moon_texture());
    let halo_tex = images.add(build_moon_halo_texture());

    let moon_mat = materials.add(StandardMaterial {
        base_color: Color::WHITE,
        base_color_texture: Some(moon_tex),
        emissive: LinearRgba::rgb(1.4, 1.5, 1.75),
        unlit: true,
        alpha_mode: AlphaMode::Blend,
        fog_enabled: false,
        ..default()
    });
    let halo_mat = materials.add(StandardMaterial {
        base_color: Color::WHITE,
        base_color_texture: Some(halo_tex),
        unlit: true,
        alpha_mode: AlphaMode::Blend,
        fog_enabled: false,
        ..default()
    });

    let moon_mesh = meshes.add(Rectangle::new(20.0, 20.0));
    let halo_mesh = meshes.add(Rectangle::new(82.0, 82.0));

    commands
        .spawn((Transform::default(), Visibility::default(), SkyAnchor))
        .with_children(|sky| {
            sky.spawn((
                Mesh3d(halo_mesh),
                MeshMaterial3d(halo_mat),
                Transform::from_xyz(14.0, 62.0, -238.0),
            ));
            sky.spawn((
                Mesh3d(moon_mesh),
                MeshMaterial3d(moon_mat),
                Transform::from_xyz(14.0, 62.0, -234.0),
            ));
        });

    // ── Dark forest floor ground plane (recentered dynamically) ──
    let ground_mat = materials.add(StandardMaterial {
        base_color: Color::srgb(0.035, 0.048, 0.045),
        perceptual_roughness: 0.95,
        metallic: 0.0,
        ..default()
    });
    let ground_mesh = meshes.add(Plane3d::default().mesh().size(900.0, 900.0));
    commands.spawn((
        Mesh3d(ground_mesh),
        MeshMaterial3d(ground_mat),
        Transform::from_xyz(0.0, -0.1, 0.0),
        GroundPlane,
    ));

    // ── Wet midnight slate asphalt + crisp white lane markings ──
    let road_mat = materials.add(StandardMaterial {
        base_color: Color::srgb(0.11, 0.125, 0.15),
        perceptual_roughness: 0.36,
        metallic: 0.08,
        reflectance: 0.65,
        ..default()
    });
    let marking_mat = materials.add(StandardMaterial {
        base_color: Color::srgb(0.84, 0.87, 0.92),
        emissive: LinearRgba::rgb(0.55, 0.58, 0.64),
        unlit: true,
        ..default()
    });

    let dash_mesh = meshes.add(Cuboid::new(0.14, 0.018, 2.0));
    let edge_mesh = meshes.add(Cuboid::new(0.1, 0.018, 4.3));

    for seg in &network.segments {
        if seg.segment_type == RoadSegmentType::Curve {
            let mesh = meshes.add(build_curve_road_mesh(seg, 24));
            commands.spawn((Mesh3d(mesh), MeshMaterial3d(road_mat.clone())));
        } else {
            let center = (seg.start_point + seg.end_point) * 0.5;
            let box_mesh = meshes.add(Cuboid::new(seg.width, ROAD_THICKNESS, seg.length));
            commands.spawn((
                Mesh3d(box_mesh),
                MeshMaterial3d(road_mat.clone()),
                Transform::from_xyz(center.x, seg.start_point.y + ROAD_THICKNESS * 0.5, center.z)
                    .with_rotation(tangent_to_quat(seg.start_tangent)),
            ));
        }

        if seg.dashed_centerline {
            let count = (seg.length / 4.2).floor() as usize;
            let edge_offset = (seg.width * 0.5 - 0.34).max(1.5);
            for i in 0..count {
                let t = (i as f32 + 0.5) / count.max(1) as f32;
                let pt = sample_bezier(&seg.control_points, t);
                let tan = compute_tangent(&seg.control_points, t);
                let right = right_normal_xz(tan);
                let rot = tangent_to_quat(tan);
                let y = pt.y + ROAD_THICKNESS + 0.012;

                if i % 2 == 0 {
                    commands.spawn((
                        Mesh3d(dash_mesh.clone()),
                        MeshMaterial3d(marking_mat.clone()),
                        Transform::from_xyz(pt.x, y, pt.z).with_rotation(rot),
                    ));
                }
                for side in [-1.0_f32, 1.0_f32] {
                    commands.spawn((
                        Mesh3d(edge_mesh.clone()),
                        MeshMaterial3d(marking_mat.clone()),
                        Transform::from_xyz(
                            pt.x + right.x * side * edge_offset,
                            y,
                            pt.z + right.z * side * edge_offset,
                        )
                        .with_rotation(rot),
                    ));
                }
            }
        }
    }

    // ── Multi-tier dark pine forest silhouettes flanking both shoulders ──
    let trunk_mat = materials.add(StandardMaterial {
        base_color: Color::srgb(0.04, 0.032, 0.028),
        perceptual_roughness: 0.95,
        ..default()
    });
    let foliage_mat = materials.add(StandardMaterial {
        base_color: Color::srgb(0.022, 0.044, 0.042),
        perceptual_roughness: 0.92,
        ..default()
    });
    let trunk_mesh = meshes.add(Cylinder::new(0.16, 1.0));
    let cone_mesh = meshes.add(Cone {
        radius: 0.5,
        height: 1.0,
    });

    let mut rng = SeededRng::new(network.seed ^ 0x5EED);
    let mut tree_count = 0usize;
    let max_trees = 240usize;

    'trees: for seg in &network.segments {
        let half_w = seg.width * 0.5;
        let count = (seg.length / 8.5).floor() as usize;
        for i in 0..count {
            if tree_count >= max_trees {
                break 'trees;
            }
            let t = ((i as f32 + rng.next_f32()) / count.max(1) as f32).clamp(0.0, 1.0);
            let pt = sample_bezier(&seg.control_points, t);
            let tan = compute_tangent(&seg.control_points, t);
            let right = right_normal_xz(tan);

            let side = if i % 2 == 0 { -1.0 } else { 1.0 };
            let depth_band = if i % 3 == 0 {
                5.0 + rng.next_f32() * 9.0
            } else {
                rng.next_f32() * 3.5
            };
            let cross = side * (half_w + 2.0 + depth_band);
            let x = pt.x + right.x * cross;
            let z = pt.z + right.z * cross;
            if is_on_road(x, z, &network.segments, 1.4) {
                continue;
            }

            let scale_h = 7.5 + rng.next_f32() * 6.0;
            let width = 2.6 + rng.next_f32() * 1.8;
            let trunk_h = scale_h * 0.34;
            let rot_y = Quat::from_rotation_y(rng.next_f32() * std::f32::consts::TAU);

            commands.spawn((
                Mesh3d(trunk_mesh.clone()),
                MeshMaterial3d(trunk_mat.clone()),
                Transform::from_xyz(x, trunk_h * 0.5 - 0.1, z)
                    .with_rotation(rot_y)
                    .with_scale(Vec3::new(1.0, trunk_h, 1.0)),
            ));
            for (tier_y, tier_w, tier_h) in [
                (trunk_h * 0.72 + scale_h * 0.22, width, scale_h * 0.42),
                (
                    trunk_h * 0.72 + scale_h * 0.48,
                    width * 0.76,
                    scale_h * 0.36,
                ),
                (
                    trunk_h * 0.72 + scale_h * 0.72,
                    width * 0.48,
                    scale_h * 0.34,
                ),
            ] {
                commands.spawn((
                    Mesh3d(cone_mesh.clone()),
                    MeshMaterial3d(foliage_mat.clone()),
                    Transform::from_xyz(x, tier_y, z)
                        .with_rotation(rot_y)
                        .with_scale(Vec3::new(tier_w, tier_h, tier_w)),
                ));
            }
            tree_count += 1;
        }
    }

    // ── Wooden utility poles + crossarms + twin overhead power lines ──
    let wood_mat = materials.add(StandardMaterial {
        base_color: Color::srgb(0.09, 0.075, 0.068),
        perceptual_roughness: 0.95,
        ..default()
    });
    let wire_mat = materials.add(StandardMaterial {
        base_color: Color::srgb(0.03, 0.04, 0.06),
        unlit: true,
        ..default()
    });
    let pole_mesh = meshes.add(Cylinder::new(0.11, 9.2));
    let crossarm_mesh = meshes.add(Cuboid::new(2.1, 0.14, 0.14));
    let wire_mesh = meshes.add(Cuboid::new(0.035, 0.035, 1.0));

    let mut poles: Vec<(Vec3, Quat)> = Vec::new();
    for seg in &network.segments {
        if poles.len() >= 24 {
            break;
        }
        let count = (seg.length / 56.0).floor().max(1.0) as usize;
        let offset = -(seg.width * 0.5 + 3.2);
        for i in 0..count {
            if poles.len() >= 24 {
                break;
            }
            let t = (i as f32 + 0.5) / count as f32;
            let pt = sample_bezier(&seg.control_points, t);
            let tan = compute_tangent(&seg.control_points, t);
            let right = right_normal_xz(tan);
            let x = pt.x + right.x * offset;
            let z = pt.z + right.z * offset;
            if is_on_road(x, z, &network.segments, 1.0) {
                continue;
            }
            let rot = tangent_to_quat(tan);
            commands.spawn((
                Mesh3d(pole_mesh.clone()),
                MeshMaterial3d(wood_mat.clone()),
                Transform::from_xyz(x, 4.4, z).with_rotation(rot),
            ));
            commands.spawn((
                Mesh3d(crossarm_mesh.clone()),
                MeshMaterial3d(wood_mat.clone()),
                Transform::from_xyz(x, 8.1, z).with_rotation(rot),
            ));
            if let Some((prev_pos, _)) = poles.last() {
                let delta = Vec3::new(x - prev_pos.x, 0.0, z - prev_pos.z);
                let span = delta.length();
                if span > 12.0 && span < 95.0 {
                    let mid = (*prev_pos + Vec3::new(x, 0.0, z)) * 0.5;
                    let yaw = tangent_to_yaw(delta);
                    let w_rot = Quat::from_rotation_y(yaw);
                    let w_right = w_rot * Vec3::X;
                    for lat in [-0.72_f32, 0.72_f32] {
                        commands.spawn((
                            Mesh3d(wire_mesh.clone()),
                            MeshMaterial3d(wire_mat.clone()),
                            Transform::from_xyz(
                                mid.x + w_right.x * lat,
                                7.75,
                                mid.z + w_right.z * lat,
                            )
                            .with_rotation(w_rot)
                            .with_scale(Vec3::new(1.0, 1.0, span)),
                        ));
                    }
                }
            }
            poles.push((Vec3::new(x, 0.0, z), rot));
        }
    }

    // ── Reflective European road delineators & steel guardrails ──
    let post_mat = materials.add(StandardMaterial {
        base_color: Color::srgb(0.75, 0.78, 0.84),
        perceptual_roughness: 0.7,
        ..default()
    });
    let refl_mat = materials.add(StandardMaterial {
        base_color: Color::WHITE,
        emissive: LinearRgba::rgb(0.9, 0.94, 1.0),
        unlit: true,
        ..default()
    });
    let rail_mat = materials.add(StandardMaterial {
        base_color: Color::srgb(0.32, 0.36, 0.42),
        metallic: 0.45,
        perceptual_roughness: 0.45,
        ..default()
    });

    let delin_post_mesh = meshes.add(Cuboid::new(0.11, 0.88, 0.08));
    let delin_refl_mesh = meshes.add(Cuboid::new(0.125, 0.16, 0.095));
    let rail_beam_mesh = meshes.add(Cuboid::new(0.09, 0.24, 1.0));
    let rail_post_mesh = meshes.add(Cuboid::new(0.08, 0.72, 0.08));

    let mut delin_count = 0usize;
    let mut rail_count = 0usize;
    for seg in &network.segments {
        let half_w = seg.width * 0.5;
        if delin_count < 90 {
            let count = (seg.length / 28.0).floor().max(1.0) as usize;
            let offset = half_w + 0.85;
            for i in 0..count {
                let t = (i as f32 + 0.4) / count as f32;
                let pt = sample_bezier(&seg.control_points, t);
                let tan = compute_tangent(&seg.control_points, t);
                let right = right_normal_xz(tan);
                let rot = tangent_to_quat(tan);
                for side in [-1.0_f32, 1.0_f32] {
                    if delin_count >= 90 {
                        break;
                    }
                    let x = pt.x + right.x * side * offset;
                    let z = pt.z + right.z * side * offset;
                    if is_on_road(x, z, &network.segments, 0.35) {
                        continue;
                    }
                    commands.spawn((
                        Mesh3d(delin_post_mesh.clone()),
                        MeshMaterial3d(post_mat.clone()),
                        Transform::from_xyz(x, 0.42, z).with_rotation(rot),
                    ));
                    commands.spawn((
                        Mesh3d(delin_refl_mesh.clone()),
                        MeshMaterial3d(refl_mat.clone()),
                        Transform::from_xyz(x, 0.72, z).with_rotation(rot),
                    ));
                    delin_count += 1;
                }
            }
        }

        if (seg.segment_type == RoadSegmentType::Curve || seg.id == 0) && rail_count < 80 {
            let steps = 8usize;
            let offset = half_w + 0.95;
            let span = (seg.length / steps as f32) * 1.05;
            for i in 0..steps {
                if rail_count >= 80 {
                    break;
                }
                let t = (i as f32 + 0.5) / steps as f32;
                let pt = sample_bezier(&seg.control_points, t);
                let tan = compute_tangent(&seg.control_points, t);
                let right = right_normal_xz(tan);
                let rot = tangent_to_quat(tan);
                let x = pt.x + right.x * offset;
                let z = pt.z + right.z * offset;
                if is_on_road(x, z, &network.segments, 0.4) {
                    continue;
                }
                commands.spawn((
                    Mesh3d(rail_beam_mesh.clone()),
                    MeshMaterial3d(rail_mat.clone()),
                    Transform::from_xyz(x, 0.62, z)
                        .with_rotation(rot)
                        .with_scale(Vec3::new(1.0, 1.0, span)),
                ));
                commands.spawn((
                    Mesh3d(rail_post_mesh.clone()),
                    MeshMaterial3d(rail_mat.clone()),
                    Transform::from_xyz(x, 0.34, z).with_rotation(rot),
                ));
                rail_count += 1;
            }
        }
    }

    // ── Eerie roadside mist silhouette (Panel 4 psychological horror touch) ──
    if let Some(origin) = network.segments.first() {
        let pt = sample_bezier(&origin.control_points, 0.68);
        let tan = compute_tangent(&origin.control_points, 0.68);
        let right = right_normal_xz(tan);
        let x = pt.x + right.x * (origin.width * 0.5 + 3.8);
        let z = pt.z + right.z * (origin.width * 0.5 + 3.8);
        let fig_mat = materials.add(StandardMaterial {
            base_color: Color::srgb(0.015, 0.02, 0.03),
            unlit: true,
            ..default()
        });
        commands
            .spawn((Transform::from_xyz(x, 0.0, z), Visibility::default()))
            .with_children(|f| {
                f.spawn((
                    Mesh3d(meshes.add(Cuboid::new(0.44, 1.05, 0.22))),
                    MeshMaterial3d(fig_mat.clone()),
                    Transform::from_xyz(0.0, 1.48, 0.0),
                ));
                f.spawn((
                    Mesh3d(meshes.add(Sphere::new(0.14))),
                    MeshMaterial3d(fig_mat.clone()),
                    Transform::from_xyz(0.0, 2.18, 0.0),
                ));
                for side in [-0.12_f32, 0.12_f32] {
                    f.spawn((
                        Mesh3d(meshes.add(Cylinder::new(0.07, 1.05))),
                        MeshMaterial3d(fig_mat.clone()),
                        Transform::from_xyz(side, 0.5, 0.0),
                    ));
                }
            });
    }

    // ── Lightweight emissive 3D delivery beacon (warm halogen ivory) ──
    let beam_mat = materials.add(StandardMaterial {
        base_color: Color::srgba(0.95, 0.82, 0.52, 0.18),
        emissive: LinearRgba::rgb(1.4, 1.15, 0.7),
        unlit: true,
        alpha_mode: AlphaMode::Blend,
        cull_mode: None,
        ..default()
    });
    let ring_mat = materials.add(StandardMaterial {
        base_color: Color::srgb(0.96, 0.84, 0.56),
        emissive: LinearRgba::rgb(1.8, 1.45, 0.85),
        unlit: true,
        ..default()
    });

    let start_pos = initial_target.unwrap_or(Vec3::new(0.0, 0.0, -200.0));
    commands
        .spawn((
            Transform::from_translation(start_pos),
            if initial_target.is_some() {
                Visibility::Visible
            } else {
                Visibility::Hidden
            },
            DeliveryBeaconRoot,
        ))
        .with_children(|b| {
            b.spawn((
                Mesh3d(meshes.add(Cylinder::new(0.85, 28.0))),
                MeshMaterial3d(beam_mat),
                Transform::from_xyz(0.0, 14.0, 0.0),
            ));
            b.spawn((
                Mesh3d(meshes.add(Torus::new(3.2, 3.45))),
                MeshMaterial3d(ring_mat),
                Transform::from_xyz(0.0, 0.3, 0.0),
                DeliveryBeaconRing,
            ));
        });
}
