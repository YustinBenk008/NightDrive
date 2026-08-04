# Subtitles

Subtitles are an accessibility layer for the narrative soundscape: while audio is unlocked,
each ambient/vehicle sound can carry an optional on-screen cue.

## Modules

- `SubtitleCue.ts` — the cue model (`text`, `startAt`, `duration`) and `selectActiveCue`,
  a pure function that returns the active cue for a given elapsed time, or `null`.
- `SubtitleTrack.ts` — the ordered cue list plus `createDemoSubtitleTrack()`, the built-in
  Phase 5 demo track:
  - `2s / 5s` — "El motor ronronea bajo el capó." (engine)
  - `10s / 6s` — "El asfalto húmedo se estira hacia la oscuridad." (road)
  - `18s / 5s` — "Un zumbido eléctrico late cerca de la carretera." (power-line hum)
    `restart()` rewinds the track so `R` (reset) replays it from the beginning.
- `SubtitleController.ts` — drives the demo track from the elapsed time and exposes the
  current active cue; toggles off when subtitles are disabled.
- `SubtitleView.ts` — renders the active cue into `#subtitles` with a speaker label
  (`[data-role="speaker"]` = "Tú"). Uses a `MutationObserver`-free, snapshot-based render so
  it only writes the DOM when the cue text actually changes.

## Behaviour

- Subtitles appear only while audio is running (the track advances inside the audio update,
  which is gated on the unlocked/running lifecycle).
- A `[data-role="subtitles"]` checkbox in the settings panel enables/disables them live.
- Between cues the container clears, so a still dark screen reads cleanly while the audio
  continues.

## Testing

Unit tests cover `selectActiveCue` boundary times (cue start, mid-cue, cue end, gaps),
`SubtitleTrack.restart()`, and the controller's enable/disable behaviour. The E2E suite
asserts a cue renders after unlock and that `#subtitles` eventually clears between cues.
