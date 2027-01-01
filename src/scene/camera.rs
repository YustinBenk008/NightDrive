use bevy::input::mouse::MouseMotion;
use bevy::prelude::*;
use bevy::window::{CursorGrabMode, PrimaryWindow};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CameraMode {
    Driver,
    Chase,
}

#[derive(Resource)]
pub struct CameraRigState {
    pub mode: CameraMode,
    pub head_yaw: f32,
    pub head_pitch: f32,
    pub reduced_motion: bool,
    pub vibration_enabled: bool,
    pub smooth_pitch: f32,
    pub smooth_roll: f32,
    pub chase_pos: Vec3,
    pub elapsed: f32,
}

impl Default for CameraRigState {
    fn default() -> Self {
        Self {
            mode: CameraMode::Driver,
            head_yaw: 0.0,
            head_pitch: 0.0,
            reduced_motion: false,
            vibration_enabled: false,
            smooth_pitch: 0.0,
            smooth_roll: 0.0,
            chase_pos: Vec3::new(0.0, 2.8, 12.0),
            elapsed: 0.0,
        }
    }
}

#[derive(Component)]
pub struct MainCamera;

pub fn spawn_camera(commands: &mut Commands) {
    commands.spawn((
        Camera3d::default(),
        Projection::Perspective(PerspectiveProjection {
            fov: 68.0_f32.to_radians(),
            near: 0.08,
            far: 850.0,
            ..default()
        }),
        DistanceFog {
            color: Color::srgb(0.11, 0.16, 0.24),
            falloff: FogFalloff::ExponentialSquared { density: 0.0076 },
            ..default()
        },
        Transform::from_xyz(-0.32, 1.8, 5.0),
        MainCamera,
    ));
}

pub fn handle_camera_controls(
    keys: Res<ButtonInput<KeyCode>>,
    mouse_buttons: Res<ButtonInput<MouseButton>>,
    mut mouse_motion: EventReader<MouseMotion>,
    mut rig: ResMut<CameraRigState>,
    mut windows: Query<&mut Window, With<PrimaryWindow>>,
) {
    if keys.just_pressed(KeyCode::KeyC) {
        rig.mode = match rig.mode {
            CameraMode::Driver => CameraMode::Chase,
            CameraMode::Chase => CameraMode::Driver,
        };
    }
    if keys.just_pressed(KeyCode::KeyV) {
        rig.head_yaw = 0.0;
        rig.head_pitch = 0.0;
    }
    if keys.just_pressed(KeyCode::KeyB) {
        rig.reduced_motion = !rig.reduced_motion;
    }
    if keys.just_pressed(KeyCode::KeyN) {
        rig.vibration_enabled = !rig.vibration_enabled;
    }

    let Ok(mut window) = windows.get_single_mut() else {
        return;
    };

    if rig.mode == CameraMode::Driver && mouse_buttons.just_pressed(MouseButton::Left) {
        window.cursor_options.grab_mode = CursorGrabMode::Locked;
        window.cursor_options.visible = false;
    }
    if keys.just_pressed(KeyCode::Escape) || rig.mode == CameraMode::Chase {
        window.cursor_options.grab_mode = CursorGrabMode::None;
        window.cursor_options.visible = true;
    }

    if rig.mode == CameraMode::Driver && window.cursor_options.grab_mode == CursorGrabMode::Locked {
        let mut delta = Vec2::ZERO;
        for ev in mouse_motion.read() {
            delta += ev.delta;
        }
        rig.head_yaw = (rig.head_yaw - delta.x * 0.0022).clamp(-1.25, 1.25);
        rig.head_pitch = (rig.head_pitch - delta.y * 0.0018).clamp(-0.45, 0.55);
    } else {
        mouse_motion.clear();
    }
}
