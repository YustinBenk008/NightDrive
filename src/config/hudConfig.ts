import type { AudioBusId } from '@/config/audioConfig';

/** Supported drive-direction labels shown in the HUD. */
export type DriveDirection = 'forward' | 'neutral' | 'reverse';

export interface HudConfig {
  readonly visibleByDefault: boolean;
  readonly compactByDefault: boolean;
  /** Max DOM refresh rate for the HUD (Hz). */
  readonly updateHz: number;
  /** Km/h at which the speedometer clamps for display. */
  readonly maxDisplayKph: number;
}

export const defaultHudConfig: HudConfig = {
  visibleByDefault: true,
  compactByDefault: false,
  updateHz: 10,
  maxDisplayKph: 260,
};

/** Formats a km/h value for the HUD (rounded, never negative, clamped). */
export function formatSpeedKph(speedKilometersPerHour: number, maxDisplayKph: number): number {
  if (!Number.isFinite(speedKilometersPerHour)) return 0;
  const clamped = Math.min(Math.max(speedKilometersPerHour, 0), maxDisplayKph);
  return Math.round(clamped);
}

/**
 * Maps the vehicle's provisional motion direction to a HUD label.
 *
 * `D` does NOT represent a real automatic transmission — there is no gearbox
 * yet. It is a documented placeholder for "forward".
 */
export function driveDirectionLabel(direction: DriveDirection): string {
  switch (direction) {
    case 'forward':
      return 'D';
    case 'neutral':
      return 'N';
    case 'reverse':
      return 'R';
  }
}

export interface HudSnapshot {
  readonly speedKph: number;
  readonly directionLabel: string;
  readonly handbrake: boolean;
  readonly lightsOn: boolean;
  readonly audioLocked: boolean;
  readonly muted: boolean;
  readonly reducedMotion: boolean;
}

/** Serializes a HUD snapshot for change detection. */
export function serializeHudSnapshot(snapshot: HudSnapshot): string {
  return [
    snapshot.speedKph,
    snapshot.directionLabel,
    snapshot.handbrake ? 1 : 0,
    snapshot.lightsOn ? 1 : 0,
    snapshot.audioLocked ? 1 : 0,
    snapshot.muted ? 1 : 0,
    snapshot.reducedMotion ? 1 : 0,
  ].join('|');
}

/** Which buses are exposed in the settings panel. */
export type SettingsBusId = Exclude<
  AudioBusId,
  'tires' | 'road' | 'collisions' | 'narrative' | 'supernatural' | 'music'
>;
