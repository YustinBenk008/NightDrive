use bevy::image::{ImageAddressMode, ImageSampler, ImageSamplerDescriptor};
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

/// Spatial visibility chunk owning one road segment's giant trees, understory,
/// utility poles, delineators, and guardrails so the entire 13 km forest renders
/// densely at high FPS by toggling chunks outside fog visibility.
#[derive(Component)]
pub struct ForestChunk {
    pub center: Vec3,
    pub radius: f32,
}

// ── Lightweight deterministic 2D value noise for pure-Rust PBR textures ──

fn hash2(x: i32, y: i32, seed: u32) -> f32 {
    let mut h = (x as u32)
        .wrapping_mul(374_761_393)
        .wrapping_add((y as u32).wrapping_mul(668_265_263))
        .wrapping_add(seed.wrapping_mul(1_442_695_041));
    h = (h ^ (h >> 13)).wrapping_mul(1_274_126_177);
    ((h ^ (h >> 16)) as f32) / 4_294_967_296.0
}

fn tileable_noise(u: f32, v: f32, period_x: i32, period_y: i32, seed: u32) -> f32 {
    let x = u * period_x as f32;
    let y = v * period_y as f32;
    let ix = x.floor() as i32;
    let iy = y.floor() as i32;
    let fx = x - ix as f32;
    let fy = y - iy as f32;
    let sx = fx * fx * (3.0 - 2.0 * fx);
    let sy = fy * fy * (3.0 - 2.0 * fy);

    let x0 = ix.rem_euclid(period_x);
    let x1 = (ix + 1).rem_euclid(period_x);
    let y0 = iy.rem_euclid(period_y);
    let y1 = (iy + 1).rem_euclid(period_y);

    let n00 = hash2(x0, y0, seed);
    let n10 = hash2(x1, y0, seed);
    let n01 = hash2(x0, y1, seed);
    let n11 = hash2(x1, y1, seed);

    let nx0 = n00 + (n10 - n00) * sx;
    let nx1 = n01 + (n11 - n01) * sx;
    nx0 + (nx1 - nx0) * sy
}

fn make_repeating_image(size: usize, data: Vec<u8>) -> Image {
    let mut img = Image::new(
        Extent3d {
            width: size as u32,
            height: size as u32,
            depth_or_array_layers: 1,
        },
        TextureDimension::D2,
        data,
        TextureFormat::Rgba8UnormSrgb,
        RenderAssetUsages::RENDER_WORLD,
    );
    img.sampler = ImageSampler::Descriptor(ImageSamplerDescriptor {
        address_mode_u: ImageAddressMode::Repeat,
        address_mode_v: ImageAddressMode::Repeat,
        address_mode_w: ImageAddressMode::Repeat,
        ..ImageSamplerDescriptor::linear()
    });
    img
}

/// Deeply furrowed colossal redwood/cedar bark RGBA texture with moss crevices.
fn build_bark_texture() -> Image {
    let size = 256usize;
    let mut data = vec![0u8; size * size * 4];
    for y in 0..size {
        for x in 0..size {
            let u = x as f32 / size as f32;
            let v = y as f32 / size as f32;

            // Deep vertical fissures + fibrous micro-grain.
            let warp = (tileable_noise(u, v, 8, 6, 11) - 0.5) * 0.04;
            let ridge_macro = tileable_noise(u + warp, v, 24, 4, 23);
            let ridge_mid = tileable_noise(u + warp * 0.6, v, 48, 8, 37);
            let fiber = tileable_noise(u, v, 96, 24, 51);
            let moss_patch = tileable_noise(u, v, 10, 6, 73);

            let h = (ridge_macro * 0.55 + ridge_mid * 0.30 + fiber * 0.15).clamp(0.0, 1.0);
            // Sharpen furrows so deep vertical crevices stand out in headlights.
            let furrow = h.powf(1.55);

            let mut r = 24.0 + furrow * 58.0;
            let mut g = 18.0 + furrow * 42.0;
            let mut b = 15.0 + furrow * 32.0;

            // Subtle nocturnal damp moss in deep crevices.
            if h < 0.42 && moss_patch > 0.56 {
                let m = ((moss_patch - 0.56) / 0.44) * (1.0 - h / 0.42);
                r -= m * 6.0;
                g += m * 22.0;
                b += m * 10.0;
            }

            let idx = (y * size + x) * 4;
            data[idx] = r.clamp(0.0, 255.0) as u8;
            data[idx + 1] = g.clamp(0.0, 255.0) as u8;
            data[idx + 2] = b.clamp(0.0, 255.0) as u8;
            data[idx + 3] = 255;
        }
    }
    make_repeating_image(size, data)
}

/// Rich dark evergreen conifer needle & shadow-dappled bough RGBA texture.
fn build_foliage_texture() -> Image {
    let size = 256usize;
    let mut data = vec![0u8; size * size * 4];
    for y in 0..size {
        for x in 0..size {
            let u = x as f32 / size as f32;
            let v = y as f32 / size as f32;

            let clump = tileable_noise(u, v, 14, 14, 101);
            let bough = tileable_noise(u, v, 32, 24, 131);
            let needles = tileable_noise(u, v, 72, 72, 163);

            let lum = (clump * 0.45 + bough * 0.35 + needles * 0.20).clamp(0.0, 1.0);
            let shade = lum.powf(1.35);

            // Nocturnal ancient redwood/pine evergreen palette with subtle moonlit teal tips.
            let r = 8.0 + shade * 24.0;
            let g = 18.0 + shade * 46.0;
            let b = 16.0 + shade * 36.0;

            let idx = (y * size + x) * 4;
            data[idx] = r.clamp(0.0, 255.0) as u8;
            data[idx + 1] = g.clamp(0.0, 255.0) as u8;
            data[idx + 2] = b.clamp(0.0, 255.0) as u8;
            data[idx + 3] = 255;
        }
    }
    make_repeating_image(size, data)
}

/// Wet dark midnight asphalt aggregate with subtle wheel-track sheen variation.
fn build_asphalt_texture() -> Image {
    let size = 256usize;
    let mut data = vec![0u8; size * size * 4];
    for y in 0..size {
        for x in 0..size {
            let u = x as f32 / size as f32;
            let v = y as f32 / size as f32;

            let grain = tileable_noise(u, v, 64, 64, 211);
            let patch = tileable_noise(u, v, 8, 12, 227);
            let track_l = (-((u - 0.30) * 9.0).powi(2)).exp();
            let track_r = (-((u - 0.70) * 9.0).powi(2)).exp();
            let sheen = (track_l + track_r) * 0.14;

            let base = 24.0 + grain * 14.0 + patch * 8.0 - sheen * 18.0;
            let idx = (y * size + x) * 4;
            data[idx] = (base * 0.92).clamp(10.0, 90.0) as u8;
            data[idx + 1] = (base * 1.00).clamp(12.0, 95.0) as u8;
            data[idx + 2] = (base * 1.16).clamp(16.0, 115.0) as u8;
            data[idx + 3] = 255;
        }
    }
    make_repeating_image(size, data)
}

/// Dark mossy forest earth & fallen pine needles texture.
fn build_forest_floor_texture() -> Image {
    let size = 256usize;
    let mut data = vec![0u8; size * size * 4];
    for y in 0..size {
        for x in 0..size {
            let u = x as f32 / size as f32;
            let v = y as f32 / size as f32;

            let soil = tileable_noise(u, v, 16, 16, 307);
            let needles = tileable_noise(u, v, 64, 64, 331);
            let moss = tileable_noise(u, v, 8, 8, 353);

            let v_mix = soil * 0.55 + needles * 0.45;
            let r = 10.0 + v_mix * 18.0;
            let mut g = 14.0 + v_mix * 24.0;
            let mut b = 12.0 + v_mix * 16.0;
            if moss > 0.52 {
                let m = (moss - 0.52) / 0.48;
                g += m * 14.0;
                b += m * 6.0;
            }
            let idx = (y * size + x) * 4;
            data[idx] = r.clamp(0.0, 255.0) as u8;
            data[idx + 1] = g.clamp(0.0, 255.0) as u8;
            data[idx + 2] = b.clamp(0.0, 255.0) as u8;
            data[idx + 3] = 255;
        }
    }
    make_repeating_image(size, data)
}

// ── Procedural Organic 3D Meshes (Attack on Titan Giant Forest) ──

struct MeshBuilder {
    positions: Vec<[f32; 3]>,
    normals: Vec<[f32; 3]>,
    uvs: Vec<[f32; 2]>,
    indices: Vec<u32>,
}

impl MeshBuilder {
    fn new() -> Self {
        Self {
            positions: Vec::new(),
            normals: Vec::new(),
            uvs: Vec::new(),
            indices: Vec::new(),
        }
    }

    fn append_tapered_branch(
        &mut self,
        start: Vec3,
        end: Vec3,
        radii: (f32, f32),
        radial_segs: usize,
        length_segs: usize,
        droop: f32,
    ) {
        let (r_start, r_end) = radii;
        let dir = (end - start).normalize_or_zero();
        if dir.length_squared() < 1e-4 {
            return;
        }
        let ref_up = if dir.y.abs() > 0.92 { Vec3::X } else { Vec3::Y };
        let side_a = dir.cross(ref_up).normalize();
        let side_b = side_a.cross(dir).normalize();

        let base_idx = self.positions.len() as u32;
        for j in 0..=length_segs {
            let v = j as f32 / length_segs as f32;
            let center = start.lerp(end, v) + Vec3::Y * (droop * v * v);
            let r = r_start + (r_end - r_start) * v;
            for i in 0..=radial_segs {
                let u = i as f32 / radial_segs as f32;
                let theta = u * std::f32::consts::TAU;
                let n = (side_a * theta.cos() + side_b * theta.sin()).normalize();
                let p = center + n * r;
                self.positions.push(p.to_array());
                self.normals.push(n.to_array());
                self.uvs.push([u * 2.0, v * 4.0]);
            }
        }
        let stride = (radial_segs + 1) as u32;
        for j in 0..length_segs as u32 {
            for i in 0..radial_segs as u32 {
                let a = base_idx + j * stride + i;
                let b = a + 1;
                let c = a + stride;
                let d = c + 1;
                self.indices.extend_from_slice(&[a, c, b, b, c, d]);
            }
        }
    }

    fn build(mut self) -> Mesh {
        // Recompute smooth area-weighted vertex normals from triangle geometry.
        let mut acc = vec![Vec3::ZERO; self.positions.len()];
        let tri_end = self.indices.len() - (self.indices.len() % 3);
        for k in (0..tri_end).step_by(3) {
            let i0 = self.indices[k] as usize;
            let i1 = self.indices[k + 1] as usize;
            let i2 = self.indices[k + 2] as usize;
            let p0 = Vec3::from_array(self.positions[i0]);
            let p1 = Vec3::from_array(self.positions[i1]);
            let p2 = Vec3::from_array(self.positions[i2]);
            let n = (p1 - p0).cross(p2 - p0);
            acc[i0] += n;
            acc[i1] += n;
            acc[i2] += n;
        }
        for (i, n) in acc.into_iter().enumerate() {
            if n.length_squared() > 1e-8 {
                self.normals[i] = n.normalize().to_array();
            }
        }

        let mut mesh = Mesh::new(
            PrimitiveTopology::TriangleList,
            RenderAssetUsages::RENDER_WORLD,
        );
        mesh.insert_attribute(Mesh::ATTRIBUTE_POSITION, self.positions);
        mesh.insert_attribute(Mesh::ATTRIBUTE_NORMAL, self.normals);
        mesh.insert_attribute(Mesh::ATTRIBUTE_UV_0, self.uvs);
        mesh.insert_indices(Indices::U32(self.indices));
        mesh
    }
}

/// Builds a colossal Attack-on-Titan-inspired giant redwood trunk (unit height 0..1,
/// unit base radius 1.0) with massive fluted buttress roots gripping the ground,
/// subtle natural trunk curve, and heavy structural high boughs.
fn build_giant_tree_trunk_mesh(variant_seed: u32) -> Mesh {
    let mut rng = SeededRng::new(variant_seed);
    let mut mb = MeshBuilder::new();

    let radial_segs = 14usize;
    let height_rings = 14usize;
    let root_lobes = if (variant_seed & 1) == 0 {
        5.0_f32
    } else {
        6.0_f32
    };
    let root_phase = rng.range(0.0, std::f32::consts::TAU);
    let sway_x = rng.range(-0.35, 0.35);
    let sway_z = rng.range(-0.35, 0.35);

    for j in 0..=height_rings {
        let v = j as f32 / height_rings as f32;
        // Extend slightly underground (-0.03) so roots anchor seamlessly into terrain.
        let y = -0.03 + v * 0.99;

        // Gentle organic trunk lean/bow.
        let bow = (v * std::f32::consts::PI).sin();
        let cx = sway_x * bow;
        let cz = sway_z * bow;

        // Natural redwood taper: wide monumental base tapering steadily to crown.
        let base_taper = (1.0 - v * 0.68).max(0.24);
        // Massive fluted Attack-on-Titan buttress roots flaring over bottom 22% of trunk.
        let root_factor = ((0.22 - v) / 0.22).clamp(0.0, 1.0).powf(2.1);

        for i in 0..=radial_segs {
            let u = i as f32 / radial_segs as f32;
            let theta = u * std::f32::consts::TAU;

            let buttress = 1.0
                + root_factor * (0.72 + 0.58 * (root_lobes * theta + root_phase).cos().max(-0.45));
            let bark_flute = 1.0 + 0.05 * ((root_lobes * 2.0) * theta + v * 3.0).sin();
            let r = base_taper * buttress * bark_flute;

            let px = cx + theta.cos() * r;
            let pz = cz + theta.sin() * r;
            mb.positions.push([px, y, pz]);
            mb.normals.push([theta.cos(), 0.0, theta.sin()]);
            mb.uvs.push([u * 4.0, v * 12.0]);
        }
    }

    let stride = (radial_segs + 1) as u32;
    for j in 0..height_rings as u32 {
        for i in 0..radial_segs as u32 {
            let a = j * stride + i;
            let b = a + 1;
            let c = a + stride;
            let d = c + 1;
            // Counter-clockwise outward-facing winding.
            mb.indices.extend_from_slice(&[a, b, c, b, d, c]);
        }
    }

    // Colossal horizontal/angled boughs high up (y = 0.42..0.86) like AOT's giant trees.
    let branch_count = 8usize;
    for b_idx in 0..branch_count {
        let bf = b_idx as f32 / branch_count as f32;
        let by = 0.42 + bf * 0.44 + rng.range(-0.02, 0.02);
        let bow = (by * std::f32::consts::PI).sin();
        let start = Vec3::new(sway_x * bow, by, sway_z * bow);

        let angle = bf * std::f32::consts::TAU * 2.35 + rng.range(-0.3, 0.3);
        let reach = rng.range(3.2, 5.6) * (1.12 - bf * 0.45);
        let rise = rng.range(0.03, 0.09);
        let end = start + Vec3::new(angle.cos() * reach, rise, angle.sin() * reach);
        let r_start = rng.range(0.24, 0.38) * (1.1 - bf * 0.35);
        let r_end = r_start * 0.28;
        mb.append_tapered_branch(start, end, (r_start, r_end), 6, 3, -0.025);
    }

    mb.build()
}

/// Builds a lush, irregular, multi-tiered evergreen giant-tree canopy (unit height
/// aligned with `build_giant_tree_trunk_mesh`, arching wide overhead to create a
/// cathedral-like forest roof above the midnight highway).
fn build_giant_tree_canopy_mesh(variant_seed: u32) -> Mesh {
    let mut rng = SeededRng::new(variant_seed ^ 0xA071);
    let mut mb = MeshBuilder::new();

    let tiers: &[(f32, f32, f32)] = &[
        // (center_y, max_radius, tier_height)
        (0.45, 5.6, 0.16),
        (0.54, 5.1, 0.16),
        (0.63, 4.5, 0.15),
        (0.72, 3.8, 0.14),
        (0.80, 3.0, 0.13),
        (0.88, 2.2, 0.12),
        (0.95, 1.35, 0.11),
    ];

    let radial_segs = 14usize;
    for (ti, &(ty, radius, th)) in tiers.iter().enumerate() {
        let phase = rng.range(0.0, std::f32::consts::TAU);
        let lobes_a = 5.0 + (ti % 3) as f32;
        let lobes_b = 9.0 + (ti % 2) as f32;
        let ox = rng.range(-0.22, 0.22);
        let oz = rng.range(-0.22, 0.22);

        let apex_idx = mb.positions.len() as u32;
        mb.positions.push([ox, ty + th, oz]);
        mb.normals.push([0.0, 1.0, 0.0]);
        mb.uvs.push([0.5, 0.0]);

        let mid_ring_start = mb.positions.len() as u32;
        for i in 0..=radial_segs {
            let u = i as f32 / radial_segs as f32;
            let theta = u * std::f32::consts::TAU;
            let jagged = 0.80
                + 0.22 * (lobes_a * theta + phase).cos()
                + 0.12 * (lobes_b * theta - phase * 1.3).sin();
            let r = radius * 0.58 * jagged;
            let y = ty + th * 0.42;
            mb.positions
                .push([ox + theta.cos() * r, y, oz + theta.sin() * r]);
            mb.normals.push([theta.cos(), 0.45, theta.sin()]);
            mb.uvs.push([u * 3.0, 0.5]);
        }

        let outer_ring_start = mb.positions.len() as u32;
        for i in 0..=radial_segs {
            let u = i as f32 / radial_segs as f32;
            let theta = u * std::f32::consts::TAU;
            let jagged = 0.72
                + 0.28 * (lobes_a * theta + phase).cos()
                + 0.16 * (lobes_b * theta + phase * 0.7).sin();
            let r = radius * jagged;
            // Realistic drooping conifer tips.
            let droop = -th * (0.28 + 0.22 * (lobes_a * theta + phase).cos().max(0.0));
            let y = ty + droop;
            mb.positions
                .push([ox + theta.cos() * r, y, oz + theta.sin() * r]);
            mb.normals.push([theta.cos(), 0.25, theta.sin()]);
            mb.uvs.push([u * 4.0, 1.0]);
        }

        let under_center = mb.positions.len() as u32;
        mb.positions.push([ox, ty + th * 0.12, oz]);
        mb.normals.push([0.0, -1.0, 0.0]);
        mb.uvs.push([0.5, 0.5]);

        for i in 0..radial_segs as u32 {
            let m0 = mid_ring_start + i;
            let m1 = m0 + 1;
            let o0 = outer_ring_start + i;
            let o1 = o0 + 1;
            // Top skirt (apex -> mid -> outer)
            mb.indices.extend_from_slice(&[apex_idx, m1, m0]);
            mb.indices.extend_from_slice(&[m0, m1, o1, m0, o1, o0]);
            // Underside foliage volume so looking up from the road feels dense & dark!
            mb.indices.extend_from_slice(&[under_center, o0, o1]);
        }
    }

    mb.build()
}

/// Builds a dense mid-story ancient pine/spruce trunk (unit height 0..1, radius ~0.35).
fn build_mid_pine_trunk_mesh(variant_seed: u32) -> Mesh {
    let mut rng = SeededRng::new(variant_seed ^ 0x419E);
    let mut mb = MeshBuilder::new();
    let radial_segs = 8usize;
    let rings = 6usize;
    let lean_x = rng.range(-0.18, 0.18);
    let lean_z = rng.range(-0.18, 0.18);

    for j in 0..=rings {
        let v = j as f32 / rings as f32;
        let y = -0.02 + v * 0.96;
        let r = (0.36 * (1.0 - v * 0.78)).max(0.06) * (1.0 + (1.0 - v).powi(3) * 0.35);
        for i in 0..=radial_segs {
            let u = i as f32 / radial_segs as f32;
            let theta = u * std::f32::consts::TAU;
            mb.positions.push([
                lean_x * v + theta.cos() * r,
                y,
                lean_z * v + theta.sin() * r,
            ]);
            mb.normals.push([theta.cos(), 0.0, theta.sin()]);
            mb.uvs.push([u * 2.0, v * 6.0]);
        }
    }
    let stride = (radial_segs + 1) as u32;
    for j in 0..rings as u32 {
        for i in 0..radial_segs as u32 {
            let a = j * stride + i;
            let b = a + 1;
            let c = a + stride;
            let d = c + 1;
            mb.indices.extend_from_slice(&[a, b, c, b, d, c]);
        }
    }
    mb.build()
}

/// Builds a multi-tiered irregular pine/spruce foliage mesh starting low (`y = 0.16`)
/// to fill the forest wall between the colossal Attack on Titan trunks.
fn build_mid_pine_canopy_mesh(variant_seed: u32) -> Mesh {
    let mut rng = SeededRng::new(variant_seed ^ 0x71E2);
    let mut mb = MeshBuilder::new();
    let tiers: &[(f32, f32, f32)] = &[
        (0.18, 2.55, 0.24),
        (0.32, 2.25, 0.23),
        (0.46, 1.92, 0.21),
        (0.60, 1.52, 0.19),
        (0.73, 1.12, 0.17),
        (0.85, 0.72, 0.17),
    ];
    let radial_segs = 10usize;
    for (ti, &(ty, radius, th)) in tiers.iter().enumerate() {
        let phase = rng.range(0.0, std::f32::consts::TAU);
        let lobes = 5.0 + (ti % 2) as f32;
        let apex_idx = mb.positions.len() as u32;
        mb.positions.push([0.0, ty + th, 0.0]);
        mb.normals.push([0.0, 1.0, 0.0]);
        mb.uvs.push([0.5, 0.0]);

        let ring_start = mb.positions.len() as u32;
        for i in 0..=radial_segs {
            let u = i as f32 / radial_segs as f32;
            let theta = u * std::f32::consts::TAU;
            let jagged = 0.74 + 0.28 * (lobes * theta + phase).cos();
            let r = radius * jagged;
            let y = ty - th * 0.18 * (lobes * theta + phase).cos().max(0.0);
            mb.positions.push([theta.cos() * r, y, theta.sin() * r]);
            mb.normals.push([theta.cos(), 0.3, theta.sin()]);
            mb.uvs.push([u * 3.0, 1.0]);
        }

        let under_idx = mb.positions.len() as u32;
        mb.positions.push([0.0, ty + th * 0.06, 0.0]);
        mb.normals.push([0.0, -1.0, 0.0]);
        mb.uvs.push([0.5, 0.5]);

        for i in 0..radial_segs as u32 {
            let o0 = ring_start + i;
            let o1 = o0 + 1;
            mb.indices.extend_from_slice(&[apex_idx, o1, o0]);
            mb.indices.extend_from_slice(&[under_idx, o0, o1]);
        }
    }
    mb.build()
}

/// Builds a dense irregular forest understory conifer/shrub cluster hugging the
/// ground between colossal roots so there are no bare gaps along the highway.
fn build_understory_bush_mesh(variant_seed: u32) -> Mesh {
    let mut rng = SeededRng::new(variant_seed ^ 0xB054);
    let mut mb = MeshBuilder::new();
    let lobes_count = 3usize;
    let radial_segs = 9usize;

    for l in 0..lobes_count {
        let ang = (l as f32 / lobes_count as f32) * std::f32::consts::TAU + rng.range(-0.3, 0.3);
        let dist = if l == 0 { 0.0 } else { rng.range(0.45, 0.85) };
        let cx = ang.cos() * dist;
        let cz = ang.sin() * dist;
        let h = if l == 0 { 1.0 } else { rng.range(0.65, 0.9) };
        let rad = if l == 0 { 1.15 } else { rng.range(0.75, 1.05) };
        let phase = rng.range(0.0, std::f32::consts::TAU);

        let apex = mb.positions.len() as u32;
        mb.positions.push([cx, h, cz]);
        mb.normals.push([0.0, 1.0, 0.0]);
        mb.uvs.push([0.5, 0.0]);

        let ring = mb.positions.len() as u32;
        for i in 0..=radial_segs {
            let u = i as f32 / radial_segs as f32;
            let theta = u * std::f32::consts::TAU;
            let r = rad * (0.76 + 0.28 * (4.0 * theta + phase).cos());
            mb.positions
                .push([cx + theta.cos() * r, -0.05, cz + theta.sin() * r]);
            mb.normals.push([theta.cos(), 0.35, theta.sin()]);
            mb.uvs.push([u * 2.0, 1.0]);
        }
        for i in 0..radial_segs as u32 {
            mb.indices
                .extend_from_slice(&[apex, ring + i + 1, ring + i]);
        }
    }
    mb.build()
}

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
        uvs.push([0.0, t * (segment.length / 8.0)]);
        uvs.push([1.0, t * (segment.length / 8.0)]);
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

/// Spawns the complete Fogbound Midnight 3D world surrounded by a towering, dense
/// Attack-on-Titan-scale forest of giant textured redwoods/pines across every
/// road segment, with spatial chunking for smooth high-FPS Linux rendering.
pub fn spawn_fogbound_world(
    commands: &mut Commands,
    meshes: &mut Assets<Mesh>,
    materials: &mut Assets<StandardMaterial>,
    images: &mut Assets<Image>,
    network: &RoadNetwork,
    initial_target: Option<Vec3>,
) {
    // ── Cold moonlit directional light angled through the towering tree crowns ──
    commands.spawn((
        DirectionalLight {
            color: Color::srgb(0.68, 0.80, 0.98),
            illuminance: 2_600.0,
            shadows_enabled: false,
            ..default()
        },
        Transform::from_xyz(35.0, 130.0, -140.0).looking_at(Vec3::ZERO, Vec3::Y),
    ));

    // ── Sky anchor (follows vehicle XZ so moon shines high above giant crowns) ──
    let moon_tex = images.add(build_moon_texture());
    let halo_tex = images.add(build_moon_halo_texture());

    let moon_mat = materials.add(StandardMaterial {
        base_color: Color::WHITE,
        base_color_texture: Some(moon_tex),
        emissive: LinearRgba::rgb(1.45, 1.55, 1.8),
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

    let moon_mesh = meshes.add(Rectangle::new(26.0, 26.0));
    let halo_mesh = meshes.add(Rectangle::new(105.0, 105.0));

    commands
        .spawn((Transform::default(), Visibility::default(), SkyAnchor))
        .with_children(|sky| {
            sky.spawn((
                Mesh3d(halo_mesh),
                MeshMaterial3d(halo_mat),
                Transform::from_xyz(16.0, 108.0, -280.0),
            ));
            sky.spawn((
                Mesh3d(moon_mesh),
                MeshMaterial3d(moon_mat),
                Transform::from_xyz(16.0, 108.0, -275.0),
            ));
        });

    // ── Procedural PBR textures ──
    let bark_tex = images.add(build_bark_texture());
    let foliage_tex = images.add(build_foliage_texture());
    let asphalt_tex = images.add(build_asphalt_texture());
    let floor_tex = images.add(build_forest_floor_texture());

    // ── Dark mossy forest floor ground plane (aligned smoothly below road top 0.12) ──
    let ground_mat = materials.add(StandardMaterial {
        base_color: Color::srgb(0.62, 0.70, 0.66),
        base_color_texture: Some(floor_tex),
        perceptual_roughness: 0.94,
        metallic: 0.0,
        uv_transform: bevy::math::Affine2::from_scale(Vec2::splat(65.0)),
        ..default()
    });
    let ground_mesh = meshes.add(Plane3d::default().mesh().size(900.0, 900.0));
    commands.spawn((
        Mesh3d(ground_mesh),
        MeshMaterial3d(ground_mat),
        Transform::from_xyz(0.0, 0.06, 0.0),
        GroundPlane,
    ));

    // ── Wet midnight slate asphalt + crisp white lane markings ──
    let road_mat = materials.add(StandardMaterial {
        base_color: Color::srgb(0.85, 0.90, 0.96),
        base_color_texture: Some(asphalt_tex),
        perceptual_roughness: 0.34,
        metallic: 0.08,
        reflectance: 0.68,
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
            let mesh = meshes.add(build_curve_road_mesh(seg, 28));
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

    // ── Shared Giant Forest Materials & Organic Procedural Mesh Variants ──
    let giant_bark_mat = materials.add(StandardMaterial {
        base_color: Color::srgb(0.95, 0.90, 0.86),
        base_color_texture: Some(bark_tex.clone()),
        perceptual_roughness: 0.92,
        metallic: 0.0,
        ..default()
    });
    let deep_bark_mat = materials.add(StandardMaterial {
        base_color: Color::srgb(0.70, 0.68, 0.66),
        base_color_texture: Some(bark_tex),
        perceptual_roughness: 0.95,
        metallic: 0.0,
        ..default()
    });
    let canopy_mat_a = materials.add(StandardMaterial {
        base_color: Color::srgb(0.86, 0.96, 0.92),
        base_color_texture: Some(foliage_tex.clone()),
        perceptual_roughness: 0.88,
        metallic: 0.0,
        ..default()
    });
    let canopy_mat_b = materials.add(StandardMaterial {
        base_color: Color::srgb(0.68, 0.82, 0.80),
        base_color_texture: Some(foliage_tex),
        perceptual_roughness: 0.92,
        metallic: 0.0,
        ..default()
    });

    // Pre-build 3 organic variants of each tree class so all ~6,500 forest entities batch cleanly.
    let giant_trunks = [
        meshes.add(build_giant_tree_trunk_mesh(network.seed ^ 0x101)),
        meshes.add(build_giant_tree_trunk_mesh(network.seed ^ 0x202)),
        meshes.add(build_giant_tree_trunk_mesh(network.seed ^ 0x303)),
    ];
    let giant_canopies = [
        meshes.add(build_giant_tree_canopy_mesh(network.seed ^ 0x101)),
        meshes.add(build_giant_tree_canopy_mesh(network.seed ^ 0x202)),
        meshes.add(build_giant_tree_canopy_mesh(network.seed ^ 0x303)),
    ];
    let mid_trunks = [
        meshes.add(build_mid_pine_trunk_mesh(network.seed ^ 0x404)),
        meshes.add(build_mid_pine_trunk_mesh(network.seed ^ 0x505)),
    ];
    let mid_canopies = [
        meshes.add(build_mid_pine_canopy_mesh(network.seed ^ 0x404)),
        meshes.add(build_mid_pine_canopy_mesh(network.seed ^ 0x505)),
    ];
    let bush_meshes = [
        meshes.add(build_understory_bush_mesh(network.seed ^ 0x606)),
        meshes.add(build_understory_bush_mesh(network.seed ^ 0x707)),
    ];

    // ── Roadside Infrastructure Meshes & Materials ──
    let wood_mat = materials.add(StandardMaterial {
        base_color: Color::srgb(0.11, 0.09, 0.08),
        perceptual_roughness: 0.95,
        ..default()
    });
    let wire_mat = materials.add(StandardMaterial {
        base_color: Color::srgb(0.03, 0.04, 0.06),
        unlit: true,
        ..default()
    });
    let post_mat = materials.add(StandardMaterial {
        base_color: Color::srgb(0.75, 0.78, 0.84),
        perceptual_roughness: 0.7,
        ..default()
    });
    let refl_mat = materials.add(StandardMaterial {
        base_color: Color::WHITE,
        emissive: LinearRgba::rgb(0.95, 0.97, 1.0),
        unlit: true,
        ..default()
    });
    let rail_mat = materials.add(StandardMaterial {
        base_color: Color::srgb(0.32, 0.36, 0.42),
        metallic: 0.45,
        perceptual_roughness: 0.45,
        ..default()
    });

    let pole_mesh = meshes.add(Cylinder::new(0.11, 9.2));
    let crossarm_mesh = meshes.add(Cuboid::new(2.1, 0.14, 0.14));
    let wire_mesh = meshes.add(Cuboid::new(0.035, 0.035, 1.0));
    let delin_post_mesh = meshes.add(Cuboid::new(0.11, 0.88, 0.08));
    let delin_refl_mesh = meshes.add(Cuboid::new(0.125, 0.16, 0.095));
    let rail_beam_mesh = meshes.add(Cuboid::new(0.09, 0.24, 1.0));
    let rail_post_mesh = meshes.add(Cuboid::new(0.08, 0.72, 0.08));

    let mut rng = SeededRng::new(network.seed ^ 0xA07F_0057);
    let mut prev_pole: Option<Vec3> = None;

    // ── Spawn Dense Attack-on-Titan Giant Forest & Roadside Props per Road Segment Chunk ──
    for seg in &network.segments {
        let half_w = seg.width * 0.5;
        let seg_mid = sample_bezier(&seg.control_points, 0.5);
        let chunk_radius = seg.length * 0.65 + 45.0;

        commands
            .spawn((
                Transform::default(),
                Visibility::Visible,
                ForestChunk {
                    center: seg_mid,
                    radius: chunk_radius,
                },
            ))
            .with_children(|chunk| {
                // 1) INNER CORRIDOR — Colossal Attack on Titan Giant Trees flanking BOTH shoulders
                let inner_steps = (seg.length / 17.0).floor().max(2.0) as usize;
                for i in 0..inner_steps {
                    for side in [-1.0_f32, 1.0_f32] {
                        let t = ((i as f32 + 0.15 + rng.next_f32() * 0.7) / inner_steps as f32)
                            .clamp(0.02, 0.98);
                        let pt = sample_bezier(&seg.control_points, t);
                        let tan = compute_tangent(&seg.control_points, t);
                        let right = right_normal_xz(tan);

                        let dist = half_w + 5.6 + rng.next_f32() * 7.8;
                        let x = pt.x + right.x * side * dist;
                        let z = pt.z + right.z * side * dist;
                        if is_on_road(x, z, &network.segments, 3.6) {
                            continue;
                        }

                        let variant = (rng.next_f32() * 3.0) as usize % 3;
                        let height = 44.0 + rng.next_f32() * 28.0; // 44m - 72m colossal giants!
                        let radius = 1.45 + rng.next_f32() * 1.15; // 3m - 6m flared root base!
                        let rot_y = Quat::from_rotation_y(rng.next_f32() * std::f32::consts::TAU);
                        let tilt = Quat::from_euler(
                            EulerRot::XYZ,
                            rng.range(-0.025, 0.025),
                            0.0,
                            rng.range(-0.025, 0.025),
                        );
                        let tf = Transform::from_xyz(x, 0.06, z)
                            .with_rotation(rot_y * tilt)
                            .with_scale(Vec3::new(radius, height, radius));

                        chunk.spawn((
                            Mesh3d(giant_trunks[variant].clone()),
                            MeshMaterial3d(giant_bark_mat.clone()),
                            tf,
                        ));
                        chunk.spawn((
                            Mesh3d(giant_canopies[variant].clone()),
                            MeshMaterial3d(if ((i + variant) & 1) == 0 {
                                canopy_mat_a.clone()
                            } else {
                                canopy_mat_b.clone()
                            }),
                            tf,
                        ));
                    }
                }

                // 2) DEEP FOREST WALL — Second & third row of 50m–78m giant trunks receding into mist
                let deep_steps = (seg.length / 19.0).floor().max(2.0) as usize;
                for i in 0..deep_steps {
                    for side in [-1.0_f32, 1.0_f32] {
                        let t = ((i as f32 + rng.next_f32()) / deep_steps as f32).clamp(0.0, 1.0);
                        let pt = sample_bezier(&seg.control_points, t);
                        let tan = compute_tangent(&seg.control_points, t);
                        let right = right_normal_xz(tan);

                        let dist = half_w + 15.5 + rng.next_f32() * 24.0;
                        let x = pt.x + right.x * side * dist;
                        let z = pt.z + right.z * side * dist;
                        if is_on_road(x, z, &network.segments, 4.5) {
                            continue;
                        }

                        let variant = (rng.next_f32() * 3.0) as usize % 3;
                        let height = 50.0 + rng.next_f32() * 28.0;
                        let radius = 1.65 + rng.next_f32() * 1.25;
                        let rot_y = Quat::from_rotation_y(rng.next_f32() * std::f32::consts::TAU);
                        let tf = Transform::from_xyz(x, 0.06, z)
                            .with_rotation(rot_y)
                            .with_scale(Vec3::new(radius, height, radius));

                        chunk.spawn((
                            Mesh3d(giant_trunks[variant].clone()),
                            MeshMaterial3d(deep_bark_mat.clone()),
                            tf,
                        ));
                        chunk.spawn((
                            Mesh3d(giant_canopies[variant].clone()),
                            MeshMaterial3d(canopy_mat_b.clone()),
                            tf,
                        ));
                    }
                }

                // 3) MID-STORY ANCIENT PINES — Filling the middle vertical gap between giant trunks
                let mid_steps = (seg.length / 11.5).floor().max(2.0) as usize;
                for i in 0..mid_steps {
                    for side in [-1.0_f32, 1.0_f32] {
                        let t = ((i as f32 + rng.next_f32()) / mid_steps as f32).clamp(0.01, 0.99);
                        let pt = sample_bezier(&seg.control_points, t);
                        let tan = compute_tangent(&seg.control_points, t);
                        let right = right_normal_xz(tan);

                        let dist = half_w + 4.4 + rng.next_f32() * 22.0;
                        let x = pt.x + right.x * side * dist;
                        let z = pt.z + right.z * side * dist;
                        if is_on_road(x, z, &network.segments, 2.5) {
                            continue;
                        }

                        let variant = (rng.next_f32() * 2.0) as usize % 2;
                        let height = 16.0 + rng.next_f32() * 15.0;
                        let width = 1.15 + rng.next_f32() * 0.75;
                        let rot_y = Quat::from_rotation_y(rng.next_f32() * std::f32::consts::TAU);
                        let tf = Transform::from_xyz(x, 0.06, z)
                            .with_rotation(rot_y)
                            .with_scale(Vec3::new(width, height, width));

                        chunk.spawn((
                            Mesh3d(mid_trunks[variant].clone()),
                            MeshMaterial3d(deep_bark_mat.clone()),
                            tf,
                        ));
                        chunk.spawn((
                            Mesh3d(mid_canopies[variant].clone()),
                            MeshMaterial3d(if ((i + variant) & 1) == 0 {
                                canopy_mat_a.clone()
                            } else {
                                canopy_mat_b.clone()
                            }),
                            tf,
                        ));
                    }
                }

                // 4) GROUND-LEVEL DENSE UNDERSTORY — Shrubs & low conifers hugging both shoulders
                let bush_steps = (seg.length / 9.5).floor().max(2.0) as usize;
                for i in 0..bush_steps {
                    for side in [-1.0_f32, 1.0_f32] {
                        let t = ((i as f32 + rng.next_f32()) / bush_steps as f32).clamp(0.01, 0.99);
                        let pt = sample_bezier(&seg.control_points, t);
                        let tan = compute_tangent(&seg.control_points, t);
                        let right = right_normal_xz(tan);

                        let dist = half_w + 3.0 + rng.next_f32() * 11.5;
                        let x = pt.x + right.x * side * dist;
                        let z = pt.z + right.z * side * dist;
                        if is_on_road(x, z, &network.segments, 1.8) {
                            continue;
                        }

                        let variant = (rng.next_f32() * 2.0) as usize % 2;
                        let h = 2.6 + rng.next_f32() * 4.2;
                        let w = 1.6 + rng.next_f32() * 1.9;
                        let rot_y = Quat::from_rotation_y(rng.next_f32() * std::f32::consts::TAU);
                        chunk.spawn((
                            Mesh3d(bush_meshes[variant].clone()),
                            MeshMaterial3d(canopy_mat_b.clone()),
                            Transform::from_xyz(x, 0.06, z)
                                .with_rotation(rot_y)
                                .with_scale(Vec3::new(w, h, w)),
                        ));
                    }
                }

                // 5) UTILITY POLES + OVERHEAD POWER LINES
                let pole_count = (seg.length / 58.0).floor().max(1.0) as usize;
                let pole_offset = -(half_w + 3.2);
                for i in 0..pole_count {
                    let t = (i as f32 + 0.5) / pole_count as f32;
                    let pt = sample_bezier(&seg.control_points, t);
                    let tan = compute_tangent(&seg.control_points, t);
                    let right = right_normal_xz(tan);
                    let x = pt.x + right.x * pole_offset;
                    let z = pt.z + right.z * pole_offset;
                    if is_on_road(x, z, &network.segments, 1.0) {
                        continue;
                    }
                    let rot = tangent_to_quat(tan);
                    chunk.spawn((
                        Mesh3d(pole_mesh.clone()),
                        MeshMaterial3d(wood_mat.clone()),
                        Transform::from_xyz(x, 4.55, z).with_rotation(rot),
                    ));
                    chunk.spawn((
                        Mesh3d(crossarm_mesh.clone()),
                        MeshMaterial3d(wood_mat.clone()),
                        Transform::from_xyz(x, 8.25, z).with_rotation(rot),
                    ));
                    if let Some(prev_pos) = prev_pole {
                        let delta = Vec3::new(x - prev_pos.x, 0.0, z - prev_pos.z);
                        let span = delta.length();
                        if span > 12.0 && span < 95.0 {
                            let mid = (prev_pos + Vec3::new(x, 0.0, z)) * 0.5;
                            let yaw = tangent_to_yaw(delta);
                            let w_rot = Quat::from_rotation_y(yaw);
                            let w_right = w_rot * Vec3::X;
                            for lat in [-0.72_f32, 0.72_f32] {
                                chunk.spawn((
                                    Mesh3d(wire_mesh.clone()),
                                    MeshMaterial3d(wire_mat.clone()),
                                    Transform::from_xyz(
                                        mid.x + w_right.x * lat,
                                        7.9,
                                        mid.z + w_right.z * lat,
                                    )
                                    .with_rotation(w_rot)
                                    .with_scale(Vec3::new(1.0, 1.0, span)),
                                ));
                            }
                        }
                    }
                    prev_pole = Some(Vec3::new(x, 0.0, z));
                }

                // 6) REFLECTIVE DELINEATORS
                let delin_count = (seg.length / 28.0).floor().max(1.0) as usize;
                let delin_offset = half_w + 0.85;
                for i in 0..delin_count {
                    let t = (i as f32 + 0.4) / delin_count as f32;
                    let pt = sample_bezier(&seg.control_points, t);
                    let tan = compute_tangent(&seg.control_points, t);
                    let right = right_normal_xz(tan);
                    let rot = tangent_to_quat(tan);
                    for side in [-1.0_f32, 1.0_f32] {
                        let x = pt.x + right.x * side * delin_offset;
                        let z = pt.z + right.z * side * delin_offset;
                        if is_on_road(x, z, &network.segments, 0.35) {
                            continue;
                        }
                        chunk.spawn((
                            Mesh3d(delin_post_mesh.clone()),
                            MeshMaterial3d(post_mat.clone()),
                            Transform::from_xyz(x, 0.50, z).with_rotation(rot),
                        ));
                        chunk.spawn((
                            Mesh3d(delin_refl_mesh.clone()),
                            MeshMaterial3d(refl_mat.clone()),
                            Transform::from_xyz(x, 0.80, z).with_rotation(rot),
                        ));
                    }
                }

                // 7) STEEL GUARDRAILS ON CURVES & ORIGIN STRETCH
                if seg.segment_type == RoadSegmentType::Curve || seg.id == 0 {
                    let steps = 8usize;
                    let offset = half_w + 0.95;
                    let span = (seg.length / steps as f32) * 1.05;
                    for i in 0..steps {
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
                        chunk.spawn((
                            Mesh3d(rail_beam_mesh.clone()),
                            MeshMaterial3d(rail_mat.clone()),
                            Transform::from_xyz(x, 0.68, z)
                                .with_rotation(rot)
                                .with_scale(Vec3::new(1.0, 1.0, span)),
                        ));
                        chunk.spawn((
                            Mesh3d(rail_post_mesh.clone()),
                            MeshMaterial3d(rail_mat.clone()),
                            Transform::from_xyz(x, 0.40, z).with_rotation(rot),
                        ));
                    }
                }
            });
    }

    // ── Eerie roadside mist silhouette (psychological horror touch) ──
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
            .spawn((Transform::from_xyz(x, 0.06, z), Visibility::default()))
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

    // ── Emissive 3D delivery beacon (warm halogen ivory) ──
    let beam_mat = materials.add(StandardMaterial {
        base_color: Color::srgba(0.95, 0.82, 0.52, 0.20),
        emissive: LinearRgba::rgb(1.45, 1.18, 0.72),
        unlit: true,
        alpha_mode: AlphaMode::Blend,
        cull_mode: None,
        ..default()
    });
    let ring_mat = materials.add(StandardMaterial {
        base_color: Color::srgb(0.96, 0.84, 0.56),
        emissive: LinearRgba::rgb(1.85, 1.48, 0.86),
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
                Mesh3d(meshes.add(Cylinder::new(0.85, 58.0))),
                MeshMaterial3d(beam_mat),
                Transform::from_xyz(0.0, 29.0, 0.0),
            ));
            b.spawn((
                Mesh3d(meshes.add(Torus::new(3.2, 3.45))),
                MeshMaterial3d(ring_mat),
                Transform::from_xyz(0.0, 0.34, 0.0),
                DeliveryBeaconRing,
            ));
        });
}
