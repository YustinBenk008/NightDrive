import { describe, expect, it } from 'vitest';
import {
  AudioListenerSynchronizer,
  computeListenerForward,
  computeListenerQuaternion,
} from '@/audio/AudioListenerSynchronizer';
import { applyQuaternion, FakeAudioEngine } from './fakes';
import type { Quat } from '@/vehicle/VehicleMath';

describe('AudioListenerSynchronizer', () => {
  it('identity camera yields a +Z listener forward (regression: no Phase 4 flip)', () => {
    // The listener quaternion is yaw-180; the engine reads forward = R·(0,0,−1).
    const q = computeListenerQuaternion({ x: 0, y: 0, z: 0, w: 1 });
    const forward = applyQuaternion(q, { x: 0, y: 0, z: -1 });
    expect(forward.x).toBeCloseTo(0, 5);
    expect(forward.y).toBeCloseTo(0, 5);
    expect(forward.z).toBeCloseTo(1, 5);
  });

  it('applies the yaw-180 listener quaternion so the engine reads +Z', () => {
    const engine = new FakeAudioEngine();
    const sync = new AudioListenerSynchronizer(engine);
    sync.update({ x: 1, y: 2, z: 3 }, { x: 0, y: 0, z: 0, w: 1 }, 'driver');

    const applied = engine.lastListenerTransform;
    expect(applied?.position).toEqual({ x: 1, y: 2, z: 3 });
    expect(applied?.rotationQuaternion).toEqual({ x: 0, y: 1, z: 0, w: 0 });
    expect(engine.listenerForward.z).toBeCloseTo(1, 5);
  });

  it('a 90° yaw points the listener forward along world +X', () => {
    const yaw90: Quat = { x: 0, y: Math.SQRT1_2, z: 0, w: Math.SQRT1_2 };
    const engine = new FakeAudioEngine();
    const sync = new AudioListenerSynchronizer(engine);
    sync.update({ x: 0, y: 0, z: 0 }, yaw90, 'driver');
    expect(engine.listenerForward.x).toBeGreaterThan(0.99);
    expect(engine.listenerForward.z).toBeCloseTo(0, 5);
  });

  it('engine.listenerForward matches computeListenerForward (backend contract)', () => {
    // 40° yaw about the world up axis (unit quaternion).
    const rotation: Quat = { x: 0, y: 0.3420201433256687, z: 0, w: 0.9396926207859083 };
    const engine = new FakeAudioEngine();
    const sync = new AudioListenerSynchronizer(engine);
    sync.update({ x: 0, y: 0, z: 0 }, rotation, 'chase');
    const expected = computeListenerForward(rotation);
    expect(engine.listenerForward.x).toBeCloseTo(expected.x, 4);
    expect(engine.listenerForward.y).toBeCloseTo(expected.y, 4);
    expect(engine.listenerForward.z).toBeCloseTo(expected.z, 4);
  });

  it('tracks mode and update count for telemetry', () => {
    const engine = new FakeAudioEngine();
    const sync = new AudioListenerSynchronizer(engine);
    sync.update({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0, w: 1 }, 'driver');
    sync.update({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0, w: 1 }, 'chase');
    expect(sync.getMode()).toBe('chase');
    expect(sync.getUpdateCount()).toBe(2);
    expect(sync.getForward().z).toBeCloseTo(1, 5);
  });
});
