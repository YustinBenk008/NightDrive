use bevy::prelude::*;

use crate::gameplay::{
    bearing_to_compass, format_timer, GameOverReason, GameplayPhase, GameplaySnapshot,
};
use crate::physics::{DriveDirection, VehicleTelemetry};
use crate::scene::CameraMode;

// Fogbound Midnight UI palette
const GLASS_BG: Color = Color::srgba(0.035, 0.055, 0.095, 0.62);
const GLASS_STRONG: Color = Color::srgba(0.035, 0.055, 0.098, 0.88);
const BORDER_MIST: Color = Color::srgba(0.69, 0.79, 0.93, 0.2);
const TEXT_MOON: Color = Color::srgb(0.86, 0.91, 0.97);
const TEXT_MIST: Color = Color::srgb(0.55, 0.64, 0.75);
const TEXT_HALOGEN: Color = Color::srgb(0.91, 0.81, 0.61);
const TEXT_CRIMSON: Color = Color::srgb(0.88, 0.32, 0.28);

#[derive(Component)]
pub struct RestartButton;

#[derive(Resource, Default)]
pub struct UiFlags {
    pub show_debug: bool,
    pub restart_requested: bool,
}

#[derive(Resource)]
pub struct UiEntities {
    pub hud_container: Entity,
    pub timer_text: Entity,
    pub score_text: Entity,
    pub distance_text: Entity,
    pub deliveries_text: Entity,
    pub objective_text: Entity,
    pub rollover_warning: Entity,
    pub speed_text: Entity,
    pub gear_text: Entity,
    pub audio_text: Entity,
    pub subtitle_text: Entity,
    pub debug_panel: Entity,
    pub debug_text: Entity,
    pub game_over_overlay: Entity,
    pub game_over_badge: Entity,
    pub game_over_reason: Entity,
    pub game_over_stats: Entity,
}

const SUBTITLE_CUES: &[(f32, f32, &str)] = &[
    (1.5, 8.5, "Un zumbido electrico late cerca de la carretera."),
    (
        11.0,
        18.0,
        "La niebla cierra el camino. Sigue el faro de entrega.",
    ),
    (
        22.0,
        29.0,
        "Algo permanece quieto entre los pinos al borde del asfalto.",
    ),
];

pub fn spawn_fogbound_ui(commands: &mut Commands) {
    let mut timer_text = Entity::PLACEHOLDER;
    let mut score_text = Entity::PLACEHOLDER;
    let mut distance_text = Entity::PLACEHOLDER;
    let mut deliveries_text = Entity::PLACEHOLDER;
    let mut objective_text = Entity::PLACEHOLDER;
    let mut rollover_warning = Entity::PLACEHOLDER;

    // ── Top-center minimalist Fogbound Midnight Gameplay HUD ──
    let hud_container = commands
        .spawn(Node {
            position_type: PositionType::Absolute,
            top: Val::Px(14.0),
            left: Val::Px(0.0),
            right: Val::Px(0.0),
            flex_direction: FlexDirection::Column,
            align_items: AlignItems::Center,
            row_gap: Val::Px(6.0),
            ..default()
        })
        .with_children(|top| {
            top.spawn((
                Node {
                    flex_direction: FlexDirection::Row,
                    column_gap: Val::Px(22.0),
                    padding: UiRect::axes(Val::Px(20.0), Val::Px(7.0)),
                    border: UiRect::all(Val::Px(1.0)),
                    ..default()
                },
                BackgroundColor(GLASS_BG),
                BorderColor(BORDER_MIST),
                BorderRadius::all(Val::Px(24.0)),
            ))
            .with_children(|bar| {
                let mut spawn_stat = |label: &str, initial: &str, color: Color| -> Entity {
                    let mut id = Entity::PLACEHOLDER;
                    bar.spawn(Node {
                        flex_direction: FlexDirection::Column,
                        align_items: AlignItems::Center,
                        ..default()
                    })
                    .with_children(|col| {
                        col.spawn((
                            Text::new(label),
                            TextFont {
                                font_size: 10.0,
                                ..default()
                            },
                            TextColor(TEXT_MIST),
                        ));
                        id = col
                            .spawn((
                                Text::new(initial),
                                TextFont {
                                    font_size: 15.0,
                                    ..default()
                                },
                                TextColor(color),
                            ))
                            .id();
                    });
                    id
                };

                timer_text = spawn_stat("TIEMPO", "01:30", TEXT_HALOGEN);
                score_text = spawn_stat("PUNTOS", "0", TEXT_MOON);
                distance_text = spawn_stat("DISTANCIA", "0.00 km", TEXT_MOON);
                deliveries_text = spawn_stat("ENTREGAS", "0", TEXT_MOON);
            });

            // Waypoint compass pill
            top.spawn((
                Node {
                    padding: UiRect::axes(Val::Px(14.0), Val::Px(4.0)),
                    border: UiRect::all(Val::Px(1.0)),
                    ..default()
                },
                BackgroundColor(GLASS_BG),
                BorderColor(BORDER_MIST),
                BorderRadius::all(Val::Px(18.0)),
            ))
            .with_children(|pill| {
                objective_text = pill
                    .spawn((
                        Text::new("[N] Parador del Km 4  260 m"),
                        TextFont {
                            font_size: 12.0,
                            ..default()
                        },
                        TextColor(TEXT_MOON),
                    ))
                    .id();
            });

            // Rollover warning banner
            rollover_warning = top
                .spawn((
                    Node {
                        display: Display::None,
                        padding: UiRect::axes(Val::Px(14.0), Val::Px(5.0)),
                        border: UiRect::all(Val::Px(1.0)),
                        ..default()
                    },
                    BackgroundColor(Color::srgba(0.32, 0.07, 0.08, 0.85)),
                    BorderColor(TEXT_CRIMSON),
                    BorderRadius::all(Val::Px(6.0)),
                ))
                .with_children(|w| {
                    w.spawn((
                        Text::new("! Vehiculo volcado ! Pulsa R para reincorporar"),
                        TextFont {
                            font_size: 12.5,
                            ..default()
                        },
                        TextColor(Color::srgb(1.0, 0.84, 0.82)),
                    ));
                })
                .id();
        })
        .id();

    // ── Bottom-left sleek vehicle telemetry card ──
    let mut speed_text = Entity::PLACEHOLDER;
    let mut gear_text = Entity::PLACEHOLDER;
    let mut audio_text = Entity::PLACEHOLDER;
    commands
        .spawn((
            Node {
                position_type: PositionType::Absolute,
                bottom: Val::Px(18.0),
                left: Val::Px(18.0),
                flex_direction: FlexDirection::Column,
                row_gap: Val::Px(5.0),
                padding: UiRect::axes(Val::Px(14.0), Val::Px(10.0)),
                border: UiRect {
                    left: Val::Px(2.0),
                    right: Val::Px(1.0),
                    top: Val::Px(1.0),
                    bottom: Val::Px(1.0),
                },
                min_width: Val::Px(144.0),
                ..default()
            },
            BackgroundColor(GLASS_BG),
            BorderColor(BORDER_MIST),
            BorderRadius::all(Val::Px(8.0)),
        ))
        .with_children(|hud| {
            speed_text = hud
                .spawn((
                    Text::new("0 km/h"),
                    TextFont {
                        font_size: 22.0,
                        ..default()
                    },
                    TextColor(TEXT_MOON),
                ))
                .id();
            gear_text = hud
                .spawn((
                    Text::new("N  |  Cabina"),
                    TextFont {
                        font_size: 12.0,
                        ..default()
                    },
                    TextColor(TEXT_HALOGEN),
                ))
                .id();
            audio_text = hud
                .spawn((
                    Text::new("Audio: ON (M)"),
                    TextFont {
                        font_size: 11.0,
                        ..default()
                    },
                    TextColor(TEXT_MIST),
                ))
                .id();
        });

    // ── Bottom-center atmospheric subtitle bar & subtle keybind strip ──
    let mut subtitle_text = Entity::PLACEHOLDER;
    commands
        .spawn(Node {
            position_type: PositionType::Absolute,
            bottom: Val::Px(16.0),
            left: Val::Px(0.0),
            right: Val::Px(0.0),
            flex_direction: FlexDirection::Column,
            align_items: AlignItems::Center,
            row_gap: Val::Px(6.0),
            ..default()
        })
        .with_children(|bot| {
            bot.spawn((
                Node {
                    padding: UiRect::axes(Val::Px(16.0), Val::Px(6.0)),
                    border: UiRect::all(Val::Px(1.0)),
                    ..default()
                },
                BackgroundColor(Color::srgba(0.03, 0.05, 0.08, 0.65)),
                BorderColor(BORDER_MIST),
                BorderRadius::all(Val::Px(6.0)),
            ))
            .with_children(|sub| {
                subtitle_text = sub
                    .spawn((
                        Text::new(""),
                        TextFont {
                            font_size: 14.0,
                            ..default()
                        },
                        TextColor(TEXT_MOON),
                    ))
                    .id();
            });

            bot.spawn((
                Text::new(
                    "WASD Conducir  |  Espacio Freno mano  |  C Camara  |  R Reiniciar  |  M Audio  |  F1 Debug",
                ),
                TextFont {
                    font_size: 10.5,
                    ..default()
                },
                TextColor(Color::srgba(0.55, 0.64, 0.75, 0.75)),
            ));
        });

    // ── Top-right F1 debug telemetry panel ──
    let mut debug_text = Entity::PLACEHOLDER;
    let debug_panel = commands
        .spawn((
            Node {
                display: Display::None,
                position_type: PositionType::Absolute,
                top: Val::Px(14.0),
                right: Val::Px(14.0),
                padding: UiRect::all(Val::Px(10.0)),
                border: UiRect::all(Val::Px(1.0)),
                min_width: Val::Px(220.0),
                ..default()
            },
            BackgroundColor(GLASS_STRONG),
            BorderColor(BORDER_MIST),
            BorderRadius::all(Val::Px(6.0)),
        ))
        .with_children(|panel| {
            debug_text = panel
                .spawn((
                    Text::new("NightDrive Native Linux"),
                    TextFont {
                        font_size: 11.5,
                        ..default()
                    },
                    TextColor(Color::srgb(0.66, 0.84, 0.76)),
                ))
                .id();
        })
        .id();

    // ── Full-screen Game Over summary overlay ──
    let mut game_over_badge = Entity::PLACEHOLDER;
    let mut game_over_reason = Entity::PLACEHOLDER;
    let mut game_over_stats = Entity::PLACEHOLDER;
    let game_over_overlay = commands
        .spawn((
            Node {
                display: Display::None,
                position_type: PositionType::Absolute,
                top: Val::Px(0.0),
                bottom: Val::Px(0.0),
                left: Val::Px(0.0),
                right: Val::Px(0.0),
                justify_content: JustifyContent::Center,
                align_items: AlignItems::Center,
                ..default()
            },
            BackgroundColor(Color::srgba(0.02, 0.03, 0.06, 0.88)),
        ))
        .with_children(|overlay| {
            overlay
                .spawn((
                    Node {
                        flex_direction: FlexDirection::Column,
                        align_items: AlignItems::Center,
                        row_gap: Val::Px(12.0),
                        padding: UiRect::all(Val::Px(28.0)),
                        width: Val::Px(420.0),
                        border: UiRect {
                            top: Val::Px(2.0),
                            bottom: Val::Px(1.0),
                            left: Val::Px(1.0),
                            right: Val::Px(1.0),
                        },
                        ..default()
                    },
                    BackgroundColor(GLASS_STRONG),
                    BorderColor(BORDER_MIST),
                    BorderRadius::all(Val::Px(10.0)),
                ))
                .with_children(|card| {
                    card.spawn((
                        Text::new("FIN DEL RECORRIDO"),
                        TextFont {
                            font_size: 24.0,
                            ..default()
                        },
                        TextColor(TEXT_MOON),
                    ));
                    game_over_reason = card
                        .spawn((
                            Text::new("Se agoto el tiempo de entrega."),
                            TextFont {
                                font_size: 14.0,
                                ..default()
                            },
                            TextColor(TEXT_MIST),
                        ))
                        .id();
                    game_over_badge = card
                        .spawn((
                            Node {
                                display: Display::None,
                                padding: UiRect::axes(Val::Px(12.0), Val::Px(4.0)),
                                border: UiRect::all(Val::Px(1.0)),
                                ..default()
                            },
                            BorderColor(TEXT_HALOGEN),
                            BorderRadius::all(Val::Px(16.0)),
                        ))
                        .with_children(|b| {
                            b.spawn((
                                Text::new("NUEVO RECORD"),
                                TextFont {
                                    font_size: 11.5,
                                    ..default()
                                },
                                TextColor(TEXT_HALOGEN),
                            ));
                        })
                        .id();
                    game_over_stats = card
                        .spawn((
                            Text::new(""),
                            TextFont {
                                font_size: 15.0,
                                ..default()
                            },
                            TextColor(TEXT_HALOGEN),
                        ))
                        .id();
                    card.spawn((
                        Button,
                        Node {
                            margin: UiRect::top(Val::Px(8.0)),
                            padding: UiRect::axes(Val::Px(26.0), Val::Px(12.0)),
                            border: UiRect::all(Val::Px(1.0)),
                            ..default()
                        },
                        BackgroundColor(Color::srgba(0.91, 0.81, 0.61, 0.16)),
                        BorderColor(TEXT_HALOGEN),
                        BorderRadius::all(Val::Px(6.0)),
                        RestartButton,
                    ))
                    .with_children(|btn| {
                        btn.spawn((
                            Text::new("CONDUCIR DE NUEVO (R)"),
                            TextFont {
                                font_size: 14.0,
                                ..default()
                            },
                            TextColor(TEXT_HALOGEN),
                        ));
                    });
                });
        })
        .id();

    commands.insert_resource(UiEntities {
        hud_container,
        timer_text,
        score_text,
        distance_text,
        deliveries_text,
        objective_text,
        rollover_warning,
        speed_text,
        gear_text,
        audio_text,
        subtitle_text,
        debug_panel,
        debug_text,
        game_over_overlay,
        game_over_badge,
        game_over_reason,
        game_over_stats,
    });
}

#[allow(clippy::too_many_arguments)]
pub fn sync_ui(
    entities: &UiEntities,
    snapshot: &GameplaySnapshot,
    telemetry: &VehicleTelemetry,
    camera_mode: CameraMode,
    audio_muted: bool,
    elapsed_sec: f32,
    flags: &mut UiFlags,
    nodes: &mut Query<&mut Node>,
    texts: &mut Query<(&mut Text, &mut TextColor)>,
    restart_btns: &Query<&Interaction, (Changed<Interaction>, With<RestartButton>)>,
) {
    for interaction in restart_btns.iter() {
        if *interaction == Interaction::Pressed {
            flags.restart_requested = true;
        }
    }

    let is_over = snapshot.phase == GameplayPhase::GameOver;
    if let Ok(mut n) = nodes.get_mut(entities.hud_container) {
        n.display = if is_over {
            Display::None
        } else {
            Display::Flex
        };
    }
    if let Ok((mut t, mut c)) = texts.get_mut(entities.timer_text) {
        **t = format_timer(snapshot.timer_seconds);
        let urgent = snapshot.phase == GameplayPhase::Active && snapshot.timer_seconds <= 15.0;
        c.0 = if urgent { TEXT_CRIMSON } else { TEXT_HALOGEN };
    }
    if let Ok((mut t, _)) = texts.get_mut(entities.score_text) {
        **t = snapshot.score.to_string();
    }
    if let Ok((mut t, _)) = texts.get_mut(entities.distance_text) {
        **t = format!("{:.2} km", snapshot.distance_meters / 1000.0);
    }
    if let Ok((mut t, _)) = texts.get_mut(entities.deliveries_text) {
        **t = snapshot.deliveries_completed.to_string();
    }
    if let Ok((mut t, _)) = texts.get_mut(entities.objective_text) {
        let compass = bearing_to_compass(snapshot.target_bearing_rad);
        **t = format!(
            "[{}] {}  {} m",
            compass,
            snapshot.target_label,
            snapshot.target_distance_meters.round() as u32
        );
    }
    if let Ok(mut n) = nodes.get_mut(entities.rollover_warning) {
        n.display = if snapshot.upside_down_warning {
            Display::Flex
        } else {
            Display::None
        };
    }

    if let Ok((mut t, _)) = texts.get_mut(entities.speed_text) {
        **t = format!("{} km/h", telemetry.speed_kph.round() as u32);
    }
    if let Ok((mut t, _)) = texts.get_mut(entities.gear_text) {
        let gear = match telemetry.direction {
            DriveDirection::Forward => "D",
            DriveDirection::Reverse => "R",
            DriveDirection::Neutral => "N",
        };
        let cam = match camera_mode {
            CameraMode::Driver => "Cabina",
            CameraMode::Chase => "Exterior",
        };
        let hb = if telemetry.handbrake { "  [P]" } else { "" };
        **t = format!("{gear}  |  {cam}{hb}");
    }
    if let Ok((mut t, _)) = texts.get_mut(entities.audio_text) {
        **t = if audio_muted {
            "Audio: MUTE (M)".to_string()
        } else {
            "Audio: ON (M)".to_string()
        };
    }

    if let Ok((mut t, _)) = texts.get_mut(entities.subtitle_text) {
        let cycle = elapsed_sec % 36.0;
        let cue = SUBTITLE_CUES
            .iter()
            .find(|(start, end, _)| cycle >= *start && cycle <= *end)
            .map(|(_, _, line)| *line)
            .unwrap_or("");
        **t = cue.to_string();
    }

    if let Ok(mut n) = nodes.get_mut(entities.debug_panel) {
        n.display = if flags.show_debug {
            Display::Flex
        } else {
            Display::None
        };
    }
    if flags.show_debug {
        if let Ok((mut t, _)) = texts.get_mut(entities.debug_text) {
            **t = format!(
                "NightDrive Native Linux (Bevy + Rapier3D)\npos: {:.1}, {:.1}, {:.1}\nspeed: {:.1} m/s ({:.0} km/h)\nrpm: {:.0}  wheels: {}/4\nphase: {:?}  best: {}",
                telemetry.position.x,
                telemetry.position.y,
                telemetry.position.z,
                telemetry.horizontal_speed_mps,
                telemetry.speed_kph,
                telemetry.estimated_rpm,
                telemetry.grounded_wheels,
                snapshot.phase,
                snapshot.best_score
            );
        }
    }

    if let Ok(mut n) = nodes.get_mut(entities.game_over_overlay) {
        n.display = if is_over {
            Display::Flex
        } else {
            Display::None
        };
    }
    if is_over {
        if let Ok(mut b) = nodes.get_mut(entities.game_over_badge) {
            b.display = if snapshot.is_new_record {
                Display::Flex
            } else {
                Display::None
            };
        }
        if let Ok((mut t, _)) = texts.get_mut(entities.game_over_reason) {
            **t = match snapshot.game_over_reason {
                Some(GameOverReason::RolledOver) => {
                    "El vehiculo volco en la oscuridad.".to_string()
                }
                _ => "Se agoto el tiempo de entrega.".to_string(),
            };
        }
        if let Ok((mut t, _)) = texts.get_mut(entities.game_over_stats) {
            **t = format!(
                "Puntuacion: {}   |   Mejor: {}\nDistancia: {:.2} km   |   Entregas: {}",
                snapshot.score,
                snapshot.best_score,
                snapshot.distance_meters / 1000.0,
                snapshot.deliveries_completed
            );
        }
    }
}
