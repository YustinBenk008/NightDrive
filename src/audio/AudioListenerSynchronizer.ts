import type { GameAudioEngine, GameListenerTransform } from '@/audio/engine/GameAudioEngine';
import type { Vec3, Quat } from '@/vehicle/VehicleMath';

/** 180° rotation about the world up axis (Y). */
const YAW_PI: Quat = { x: 0, y: 1, z: 0, w: 0 };

/**
 * Babylon's AudioEngineV2 listener computes its WebAudio forward as
 * `R · Vector3.RightHandedForwardReadOnly` = `R · (0,0,−1)`. The game camera
 * looks along +Z, so the listener quaternion must be the camera rotation
 * composed with a 180° yaw to make the perceived forward land on +Z.
 *
 * This is the left-handed scene → right-handed WebAudio conversion, NOT the
 * Phase 4 camera flip. It is pinned by regression tests.
 */
export function computeListenerQuaternion(cameraRotation: Readonly<Quat>): Quat {
  return multiplyQuaternions(cameraRotation, YAW_PI);
}

/** Rotates the +Z axis by a quaternion (game convention for "forward"). */
export function rotateForward(rotation: Readonly<Quat>): Vec3 {
  const x = rotation.x;
  const y = rotation.y;
  const z = rotation.z;
  const w = rotation.w;
  return {
    x: 2 * (x * z + y * w),
    y: 2 * (y * z - x * w),
    z: 1 - 2 * (x * x + y * y),
  };
}

function multiplyQuaternions(a: Readonly<Quat>, b: Readonly<Quat>): Quat {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

/** What the audio backend should read back as the listener's world forward. */
export function computeListenerForward(cameraRotation: Readonly<Quat>): Vec3 {
  return rotateForward(cameraRotation);
}

/**
 * Keeps the audio listener glued to the active camera every visual frame.
 * `mode` drives nothing here except telemetry; the audio controllers use the
 * same camera mode independently to shape their mixes.
 */
export class AudioListenerSynchronizer {
  private readonly engine: GameAudioEngine;
  private lastForward: Vec3 = { x: 0, y: 0, z: 1 };
  private lastMode: string = 'driver';
  private updateCount = 0;

  constructor(engine: GameAudioEngine) {
    this.engine = engine;
  }

  update(position: Vec3, cameraRotation: Quat, mode: string): void {
    const rotation = computeListenerQuaternion(cameraRotation);
    const transform: GameListenerTransform = { position, rotationQuaternion: rotation };
    this.engine.setListenerTransform(transform);
    this.lastForward = computeListenerForward(cameraRotation);
    this.lastMode = mode;
    this.updateCount++;
  }

  getForward(): Vec3 {
    return { ...this.lastForward };
  }

  getMode(): string {
    return this.lastMode;
  }

  getUpdateCount(): number {
    return this.updateCount;
  }
}
