# HUD

The HUD (`src/ui/hud/HudView.ts`, container `#hud`) is a minimal speedometer overlay styled
to match the Catppuccin Mocha palette used across the game (`#11111B` background blocks on a
transparent canvas, `#CDD6F4` text).

## Elements

- `[data-role="speed"]` — current speed in km/h (`Math.round` of the physics speed).
- `[data-role="gear"]` — gear indicator (N/D/R, provisional).
- `[data-role="handbrake"]` / `[data-role="lights"]` — status pills (P/L).
- `[data-action="toggle-audio"]` — audio mute button; `aria-pressed` mirrors the master-mute
  state so assistive tech and E2E tests can read it.
- `[data-role="audio-locked"]` — 🔇 while audio is locked, 🔊 once the user unlocks sound.

## Rendering contract

`HudView.update(snapshot)` only re-renders when its **serialized snapshot** changes
(`serializeHudSnapshot`). Driving this from the game loop every frame is therefore free: the
DOM is touched only when a displayed value actually changes. `update()` accepts `undefined`
(initial boot) to render the zero state without resetting the mute button's pressed flag.

`HudView` was built as the pure, testable half of the audio-HUD work: it has no DOM framework
dependency, its snapshot serialization is unit-tested, and E2E drives it through the real
game (`#hud [data-role="speed"]` etc.).
