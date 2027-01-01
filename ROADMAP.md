# NightDrive — Native Linux Roadmap

## Completed

- **Web Prototype (Phases 0–7):** Archived on branch `web-archive` (TypeScript, Babylon.js, Rapier WASM, Fogbound Midnight visuals, 480 unit tests + 37 Playwright E2E tests).
- **Native Linux Architecture Migration (Rust + Bevy 0.15 + Rapier3D 0.22):**
  - Pure native Linux ELF binary (`wayland` + `x11`, Vulkan/OpenGL via `wgpu`, ALSA/PipeWire native WAV audio, XDG `~/.local/share/nightdrive/save.json` save system, `.desktop` launcher).
  - Native Rapier3D fixed 60 Hz 4-wheel raycast vehicle physics (suspension, friction ellipse, Ackermann steering, torque taper, handbrake, reset, upside-down detection).
  - Deterministic Mulberry32 procedural road network (`straight`, cubic Bézier `curve`, T-`junction`) with cuboid/trimesh colliders and dynamic ground recentering.
  - Fogbound Midnight Drive 3D visuals: exponential slate-blue mist, procedural cratered full moon + halo, wet asphalt with white dashes & shoulder edge lines, layered dark pine forest, wooden utility poles + power lines, reflective delineators, guardrails, eerie roadside silhouette, 1980s cabin with procedural backlit dials, wipers, mirror, steering wheel + hands, and burgundy hatchback exterior with crimson taillights.
  - Complete Phase 7 gameplay loop (deliveries, countdown timer, distance + delivery + time-bonus scoring, rollover grace, Game Over summary, XDG persistence) and headless `cargo test` suite + GitHub Actions Linux binary CI.

## Next

- **Phase 8 — Narrative Engine & Horror Events:** Synchronized radio/cassette horror stories, road-triggered paranormal encounters, weather/rain shaders, and Blender GLTF final vehicle/environment assets.
- **Linux Packaging:** AppImage / Flatpak / `.deb` release packages via GitHub Releases.
