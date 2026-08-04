#!/usr/bin/env bash
# Asset validator: verifies required WAV audio assets exist and have a valid
# RIFF header. Extend with GLB validation in future phases.
set -u

FAILED=0

AUDIO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../public/audio" && pwd)"

AUDIO_FILES=(
  "vehicle/engine-idle.wav"
  "vehicle/engine-low.wav"
  "vehicle/engine-mid.wav"
  "vehicle/engine-high.wav"
  "vehicle/engine-load.wav"
  "vehicle/road-loop.wav"
  "vehicle/wind-loop.wav"
  "vehicle/tire-screech.wav"
  "vehicle/collision-1.wav"
  "vehicle/collision-2.wav"
  "environment/night-ambience.wav"
  "environment/powerline-hum.wav"
)

for rel in "${AUDIO_FILES[@]}"; do
  file="$AUDIO_DIR/$rel"
  if [[ ! -f "$file" ]]; then
    echo "MISSING $rel"
    FAILED=1
    continue
  fi
  if [[ $(stat -c%s "$file") -lt 1000 ]]; then
    echo "TOO SMALL $rel"
    FAILED=1
    continue
  fi
  magic="$(head -c4 "$file")"
  if [[ "$magic" != "RIFF" ]]; then
    echo "BAD HEADER $rel (got '$magic')"
    FAILED=1
    continue
  fi
  echo "ok $rel"
done

if [[ $FAILED -eq 0 ]]; then
  echo "Asset validation: ${#AUDIO_FILES[@]} audio assets OK."
  exit 0
fi

echo "Asset validation FAILED."
exit 1
