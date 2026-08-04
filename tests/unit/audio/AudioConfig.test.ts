import { describe, expect, it } from 'vitest';
import { AudioConfig } from '@/audio/AudioConfig';

describe('AudioConfig runtime settings', () => {
  it('uses default bus volumes when none are provided', () => {
    const config = new AudioConfig({});
    expect(config.getBusVolume('master')).toBeCloseTo(0.8, 5);
    expect(config.getBusVolume('engine')).toBe(1);
  });

  it('clamps volumes into [0, 1]', () => {
    const config = new AudioConfig({ volumes: { master: 3, engine: -1 } });
    expect(config.getBusVolume('master')).toBe(1);
    expect(config.getBusVolume('engine')).toBe(0);
  });

  it('applies master mute to every effective volume', () => {
    const config = new AudioConfig({});
    expect(config.getEffectiveVolume('engine')).toBe(1);
    config.setMasterMuted(true);
    expect(config.getEffectiveVolume('engine')).toBe(0);
    expect(config.getEffectiveVolume('ui')).toBe(0);
    config.setMasterMuted(false);
    expect(config.getEffectiveVolume('engine')).toBe(1);
  });

  it('combines per-bus mute with the master flag', () => {
    const config = new AudioConfig({});
    config.setMuted('tires', true);
    expect(config.getEffectiveVolume('tires')).toBe(0);
    expect(config.getEffectiveVolume('engine')).toBe(1);
  });

  it('notifies subscribers only on actual changes', () => {
    const config = new AudioConfig({});
    let calls = 0;
    config.subscribe((): void => {
      calls++;
    });

    config.setBusVolume('engine', 1);
    expect(calls).toBe(0);

    config.setBusVolume('engine', 0.4);
    expect(calls).toBe(1);

    config.toggleMuted('tires');
    expect(calls).toBe(2);

    config.toggleMasterMuted();
    expect(calls).toBe(3);
  });

  it('unsubscribe stops notifications', () => {
    const config = new AudioConfig({});
    let calls = 0;
    const unsubscribe = config.subscribe((): void => {
      calls++;
    });
    unsubscribe();
    config.setBusVolume('engine', 0.2);
    expect(calls).toBe(0);
  });

  it('clamps subtitle appearance values', () => {
    const config = new AudioConfig({});
    config.setSubtitleConfig({ sizeScale: 9, backgroundOpacity: 2, maxWidthPx: -5 });
    const subtitle = config.getSubtitleConfig();
    expect(subtitle.sizeScale).toBe(2);
    expect(subtitle.backgroundOpacity).toBe(1);
    expect(subtitle.maxWidthPx).toBe(900);
    expect(subtitle.enabled).toBe(true);
  });

  it('toggle master mute flips the flag', () => {
    const config = new AudioConfig({});
    expect(config.isMasterMuted()).toBe(false);
    config.toggleMasterMuted();
    expect(config.isMasterMuted()).toBe(true);
  });

  it('getBusSnapshot returns all buses', () => {
    const config = new AudioConfig({});
    const snapshot = config.getBusSnapshot();
    expect(Object.keys(snapshot)).toHaveLength(11);
    expect(snapshot.master.muted).toBe(false);
  });
});
