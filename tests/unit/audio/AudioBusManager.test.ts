import { describe, expect, it } from 'vitest';
import { AudioBusManager } from '@/audio/AudioBusManager';
import { FakeAudioBus } from './fakes';

function makeBuses(ids: Array<'master' | 'engine' | 'tires'>): FakeAudioBus[] {
  return ids.map((id) => new FakeAudioBus(id));
}

describe('AudioBusManager', () => {
  it('initializes volumes from defaults and clamps out-of-range input', () => {
    const buses = makeBuses(['master', 'engine']);
    const manager = new AudioBusManager(buses, { master: 0.8 });

    manager.setVolume('master', 1.5);
    expect(manager.getVolume('master')).toBe(1);
    expect(buses[0]?.volume).toBe(1);

    manager.setVolume('engine', -2);
    expect(manager.getVolume('engine')).toBe(0);

    manager.setVolume('master', Number.NaN);
    expect(manager.getVolume('master')).toBe(0);
  });

  it('mutes by remembering volume and forwarding a zero gain', () => {
    const buses = makeBuses(['master']);
    const manager = new AudioBusManager(buses, { master: 0.8 });
    manager.setVolume('master', 0.8);

    manager.setMuted('master', true);
    expect(manager.isMuted('master')).toBe(true);
    expect(manager.getVolume('master')).toBe(0.8);
    expect(manager.getEffectiveVolume('master')).toBe(0);
    expect(buses[0]?.volume).toBe(0);
    expect(buses[0]?.muted).toBe(true);

    manager.setMuted('master', false);
    expect(manager.getEffectiveVolume('master')).toBeCloseTo(0.8, 5);
    expect(buses[0]?.volume).toBeCloseTo(0.8, 5);
  });

  it('returns a full typed snapshot', () => {
    const buses = makeBuses(['master', 'engine', 'tires']);
    const manager = new AudioBusManager(buses, { master: 0.5, engine: 0.6, tires: 1 });
    manager.setMuted('tires', true);

    const snapshot = manager.getSnapshot();
    expect(snapshot.master).toEqual({ volume: 0.5, muted: false, effective: 0.5 });
    expect(snapshot.engine).toEqual({ volume: 0.6, muted: false, effective: 0.6 });
    expect(snapshot.tires).toEqual({ volume: 1, muted: true, effective: 0 });
  });

  it('master mute silences every bus while remembering volumes', () => {
    const buses = makeBuses(['master', 'engine', 'tires']);
    const manager = new AudioBusManager(buses, { master: 0.8, engine: 0.9, tires: 0.5 });
    manager.setMasterMuted(true);
    expect(manager.isMasterMuted()).toBe(true);
    for (const bus of buses) {
      expect(bus.volume).toBe(0);
    }
    expect(manager.getEffectiveVolume('engine')).toBe(0);
    expect(manager.getVolume('engine')).toBeCloseTo(0.9, 5);

    manager.setMasterMuted(false);
    expect(buses[0]?.volume).toBeCloseTo(0.8, 5);
    expect(manager.getEffectiveVolume('engine')).toBeCloseTo(0.9, 5);
  });

  it('ignores unknown bus ids', () => {
    const buses = makeBuses(['master']);
    const manager = new AudioBusManager(buses);
    manager.setVolume('engine', 0.5);
    manager.setMuted('engine', true);
    expect(manager.has('master')).toBe(true);
    expect(manager.has('engine')).toBe(false);
  });

  it('resetToDefaults restores each volume and preserves mutes', () => {
    const buses = makeBuses(['master', 'engine']);
    const manager = new AudioBusManager(buses, { master: 0.8, engine: 0.9 });
    manager.setVolume('master', 0.1);
    manager.setMuted('engine', true);

    manager.resetToDefaults({ master: 0.8, engine: 0.9 });
    expect(manager.getVolume('master')).toBeCloseTo(0.8, 5);
    expect(manager.getVolume('engine')).toBeCloseTo(0.9, 5);
    expect(manager.getEffectiveVolume('engine')).toBe(0);
  });

  it('dispose clears all handles', () => {
    const buses = makeBuses(['master']);
    const manager = new AudioBusManager(buses);
    manager.dispose();
    expect(manager.has('master')).toBe(false);
  });
});
