# NightDrive (Native Linux)

A native Linux 3D nighttime psychological-horror driving game built with **Rust**, **Bevy 0.15** (Vulkan / OpenGL via `wgpu`, native Wayland & X11), and **Rapier3D 0.22**.

> The previous TypeScript / Babylon.js web version is archived on the [`web-archive`](https://github.com/YustinBenk008/NightDrive/tree/web-archive) branch.

## Vision

Drive alone at midnight down fogbound pine-lined roads in a late-1980s hatchback, following nocturnal delivery beacons against the clock while atmospheric audio and roadside anomalies close in through the mist.

## Native Linux Tech Stack

- **Language:** Rust (edition 2021)
- **3D Engine & UI:** Bevy 0.15 (`wgpu` Vulkan/OpenGL, Wayland + X11, Bevy UI, Bevy Audio)
- **Physics:** Rapier3D 0.22 (fixed 60 Hz 4-wheel raycast suspension, friction-ellipse tire model, Ackermann steering, cuboid + Bézier trimesh road colliders)
- **Persistence:** XDG-compliant JSON save file (`~/.local/share/nightdrive/save.json`)

## Linux Prerequisites

### Ubuntu / Debian
```bash
sudo apt-get install -y pkg-config libasound2-dev libudev-dev \
  libx11-dev libwayland-dev libxkbcommon-dev \
  libxi-dev libxcursor-dev libxrandr-dev lld
```

### Arch Linux
```bash
sudo pacman -S --needed pkgconf alsa-lib systemd-libs libx11 wayland libxkbcommon lld
```

### Fedora
```bash
sudo dnf install -y pkg-config alsa-lib-devel systemd-devel \
  libX11-devel wayland-devel libxkbcommon-devel lld
```

## Build & Run on Linux

```bash
# Run headless unit tests (physics, vehicle, procedural roads, gameplay, persistence)
cargo test

# Run the native Linux game (optimized release build)
cargo run --release

# Or build standalone ELF binary: ./target/release/nightdrive
cargo build --release
```

A freedesktop desktop launcher is provided in [packaging/nightdrive.desktop](packaging/nightdrive.desktop).

## Controls

| Key / Input | Action |
| --- | --- |
| `W` / `↑` | Throttle |
| `S` / `↓` | Brake / reverse (when stopped) |
| `A` / `D` or `←` / `→` | Steer |
| `Space` | Handbrake |
| `C` | Toggle Driver cabin ↔ Chase exterior camera |
| Left Click | Capture cursor for head look (Driver mode) |
| `V` | Recenter driver view |
| `Escape` | Release cursor |
| `R` | Reset vehicle & restart run |
| `B` | Toggle reduced camera motion |
| `N` | Toggle cabin vibration |
| `M` | Toggle master audio mute |
| `F1` | Toggle debug telemetry overlay |

## Project Structure

```
Cargo.toml
.cargo/config.toml           # Fast lld linker on x86_64 Linux
assets/audio/                # Native WAV loops (engine, road, wind, night ambience)
packaging/nightdrive.desktop # Freedesktop Linux desktop launcher
src/
├── main.rs                  # Native Bevy App, 60 Hz Rapier3D loop, input & camera sync
├── lib.rs                   # Library crate root for headless tests
├── config.rs                # Vehicle, road, and gameplay tuning + validation
├── persistence.rs           # XDG JSON SaveSystem (~/.local/share/nightdrive/save.json)
├── audio.rs                 # Native Bevy WAV audio loops with RPM pitch & mute
├── ui.rs                    # Fogbound Midnight HUD, subtitles, debug panel, Game Over
├── road/
│   ├── math.rs              # Pure cubic Bézier math (right-handed -Z forward)
│   └── generator.rs         # Deterministic Mulberry32 road frontier generator
├── physics/
│   ├── world.rs             # Rapier3D PhysicsWorld, road cuboids/trimeshes, dynamic ground
│   └── vehicle.rs           # 4-wheel raycast suspension, friction ellipse, Ackermann steer
├── gameplay/
│   ├── planner.rs           # Deterministic nocturnal roadside delivery waypoint planner
│   └── controller.rs        # Ready/Active/GameOver state machine, timer, scoring, rollover
└── scene/
    ├── world.rs             # Fogbound Midnight EXP2 fog, cratered moon + halo, wet asphalt, pine forest, utility poles + wires, delineators, guardrails, mist silhouette, 3D beacon
    ├── vehicle_visual.rs    # 1980s cabin (backlit gauges, wipers, mirror, wheel + hands) & burgundy hatchback exterior
    └── camera.rs            # Driver first-person & Chase camera rig with mouse-look
```
