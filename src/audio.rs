use bevy::audio::{PlaybackMode, Volume};
use bevy::prelude::*;

#[derive(Resource)]
pub struct AudioControlState {
    pub muted: bool,
    pub master_volume: f32,
}

impl Default for AudioControlState {
    fn default() -> Self {
        Self {
            muted: false,
            master_volume: 0.75,
        }
    }
}

#[derive(Component)]
pub struct EngineAudioLoop;

#[derive(Component)]
pub struct RoadAudioLoop;

#[derive(Component)]
pub struct WindAudioLoop;

#[derive(Component)]
pub struct AmbientAudioLoop;

/// Spawns looping native Linux WAV audio streams from `assets/audio/`.
pub fn spawn_audio_loops(commands: &mut Commands, asset_server: &AssetServer) {
    let loop_settings = |vol: f32| PlaybackSettings {
        mode: PlaybackMode::Loop,
        volume: Volume::new(vol),
        ..default()
    };

    commands.spawn((
        AudioPlayer::new(asset_server.load("audio/vehicle/engine-low.wav")),
        loop_settings(0.22),
        EngineAudioLoop,
    ));
    commands.spawn((
        AudioPlayer::new(asset_server.load("audio/vehicle/road-loop.wav")),
        loop_settings(0.0),
        RoadAudioLoop,
    ));
    commands.spawn((
        AudioPlayer::new(asset_server.load("audio/vehicle/wind-loop.wav")),
        loop_settings(0.0),
        WindAudioLoop,
    ));
    commands.spawn((
        AudioPlayer::new(asset_server.load("audio/environment/night-ambience.wav")),
        loop_settings(0.26),
        AmbientAudioLoop,
    ));
}

pub fn handle_audio_mute_input(
    keys: Res<ButtonInput<KeyCode>>,
    mut audio_state: ResMut<AudioControlState>,
) {
    if keys.just_pressed(KeyCode::KeyM) {
        audio_state.muted = !audio_state.muted;
    }
}

#[allow(clippy::too_many_arguments, clippy::type_complexity)]
pub fn update_audio_loops(
    audio_state: Res<AudioControlState>,
    speed_mps: f32,
    rpm: f32,
    grounded: bool,
    engine_q: &mut Query<&AudioSink, With<EngineAudioLoop>>,
    road_q: &mut Query<&AudioSink, (With<RoadAudioLoop>, Without<EngineAudioLoop>)>,
    wind_q: &mut Query<
        &AudioSink,
        (
            With<WindAudioLoop>,
            Without<EngineAudioLoop>,
            Without<RoadAudioLoop>,
        ),
    >,
    ambient_q: &mut Query<
        &AudioSink,
        (
            With<AmbientAudioLoop>,
            Without<EngineAudioLoop>,
            Without<RoadAudioLoop>,
            Without<WindAudioLoop>,
        ),
    >,
) {
    let master = if audio_state.muted {
        0.0
    } else {
        audio_state.master_volume
    };
    let norm_rpm = ((rpm - 800.0) / 6_000.0).clamp(0.0, 1.0);
    let speed_norm = (speed_mps / 36.0).clamp(0.0, 1.0);

    if let Ok(sink) = engine_q.get_single_mut() {
        sink.set_volume((0.20 + norm_rpm * 0.34) * master);
        sink.set_speed(0.75 + norm_rpm * 1.45);
    }
    if let Ok(sink) = road_q.get_single_mut() {
        let road_vol = if grounded { speed_norm * 0.38 } else { 0.04 };
        sink.set_volume(road_vol * master);
        sink.set_speed(0.85 + speed_norm * 0.55);
    }
    if let Ok(sink) = wind_q.get_single_mut() {
        let wind_t = ((speed_mps - 6.0) / 28.0).clamp(0.0, 1.0);
        sink.set_volume(wind_t * 0.28 * master);
    }
    if let Ok(sink) = ambient_q.get_single_mut() {
        sink.set_volume(0.28 * master);
    }
}
