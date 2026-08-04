import { describe, expect, it } from 'vitest';
import { AudioConfig } from '@/audio/AudioConfig';
import { AudioBusManager } from '@/audio/AudioBusManager';
import { AudioSettingsController } from '@/audio/AudioSettingsController';
import { FakeAudioBus } from './fakes';

function setup(): {
  config: AudioConfig;
  busManager: AudioBusManager;
  controller: AudioSettingsController;
  buses: FakeAudioBus[];
} {
  const buses = [
    new FakeAudioBus('master'),
    new FakeAudioBus('engine'),
    new FakeAudioBus('environment'),
  ];
  const config = new AudioConfig({ volumes: { master: 0.8, engine: 0.9 } });
  const busManager = new AudioBusManager(buses);
  const controller = new AudioSettingsController(config, busManager);
  return { config, busManager, controller, buses };
}

describe('AudioSettingsController', () => {
  it('applies the initial settings to the graph on construction', () => {
    const { buses } = setup();
    expect(buses[0]?.volume).toBeCloseTo(0.8, 5);
    expect(buses[1]?.volume).toBeCloseTo(0.9, 5);
  });

  it('reacts to config changes via subscription', () => {
    const { config, buses } = setup();
    config.setBusVolume('engine', 0.3);
    expect(buses[1]?.volume).toBeCloseTo(0.3, 5);

    config.setMuted('environment', true);
    expect(buses[2]?.volume).toBe(0);
    expect(buses[2]?.muted).toBe(true);
  });

  it('toggleMasterMute keeps UI and graph consistent', () => {
    const { controller, config, buses } = setup();
    const next = controller.toggleMasterMute();
    expect(next).toBe(true);
    expect(controller.isMasterMuted()).toBe(true);
    expect(buses[0]?.volume).toBe(0);
    expect(config.isMasterMuted()).toBe(true);
  });

  it('reports a snapshot of volumes and mutes', () => {
    const { controller, config } = setup();
    config.setMuted('engine', true);
    const snapshot = controller.getSnapshot();
    expect(snapshot.masterMuted).toBe(false);
    expect(snapshot.busVolumes.master).toBeCloseTo(0.8, 5);
    expect(snapshot.busMuted.engine).toBe(true);
  });

  it('dispose unsubscribes from the config', () => {
    const { controller, config, buses } = setup();
    controller.dispose();
    config.setBusVolume('engine', 0.1);
    expect(buses[1]?.volume).not.toBeCloseTo(0.1, 5);
  });
});
