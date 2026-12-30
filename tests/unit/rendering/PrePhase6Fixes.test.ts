import { describe, expect, it, vi } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { UniversalCamera } from '@babylonjs/core/Cameras/universalCamera';
import { Vector3, Quaternion } from '@babylonjs/core/Maths/math.vector';
import { defaultCabinConfig } from '@/config/cabinConfig';
import { defaultCameraConfig } from '@/config/cameraConfig';
import { CabinAnchorRegistry } from '@/rendering/vehicle/CabinAnchorPoints';
import { createCabinMaterials } from '@/rendering/vehicle/CabinMaterials';
import { InstrumentClusterVisual } from '@/rendering/vehicle/InstrumentClusterVisual';
import { ChaseCameraController } from '@/camera/ChaseCameraController';
import { AudioDebugMetrics } from '@/ui/audio/AudioDebugMetrics';
import { AudioSettingsView } from '@/ui/audio/AudioSettingsView';
import { computeEngineDriveFactor } from '@/vehicle/VehicleController';
import { zeroVehicleMotionState } from '@/vehicle/VehicleMotionState';

describe('InstrumentClusterVisual parenting and needle smoothing', () => {
  it('parents instrumentCluster_root to cabinRoot and smoothly damps needles', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    try {
      const anchors = new CabinAnchorRegistry(scene, defaultCabinConfig);
      const materials = createCabinMaterials(scene, defaultCabinConfig.palette);
      const cluster = new InstrumentClusterVisual(scene, anchors, materials, {
        speedometer: defaultCabinConfig.speedometer,
        tachometer: defaultCabinConfig.tachometer,
      });

      const clusterRoot = scene.getTransformNodeByName('instrumentCluster_root');
      expect(clusterRoot).not.toBeNull();
      expect(clusterRoot?.parent).toBe(anchors.root);

      const speedNeedle = scene.getMeshByName('instrumentCluster_speedNeedle')!;
      const fastMotion = { ...zeroVehicleMotionState(), speedKilometersPerHour: 120 };

      // A single short frame must move smoothly toward the target, not jump instantaneously.
      cluster.update(fastMotion, 5000, 1 / 60);
      const afterOneFrame = Math.abs(speedNeedle.rotation.z);
      expect(afterOneFrame).toBeGreaterThan(0);

      for (let i = 0; i < 60; i++) {
        cluster.update(fastMotion, 5000, 1 / 60);
      }
      const afterOneSecond = Math.abs(speedNeedle.rotation.z);
      expect(afterOneSecond).toBeGreaterThan(afterOneFrame * 2);

      cluster.dispose();
    } finally {
      scene.dispose();
      engine.dispose();
    }
  });
});

describe('ChaseCameraController local-space offset', () => {
  it('rotates the chase offset with the vehicle yaw (90deg and 180deg)', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    try {
      const camera = new UniversalCamera('chaseTest', Vector3.Zero(), scene);
      camera.rotationQuaternion = Quaternion.Identity();
      const chase = new ChaseCameraController(camera, defaultCameraConfig);

      // Facing +X (90deg yaw around Y): local -Z offset (behind car) must map to world -X.
      const yaw90 = Quaternion.RotationAxis(Vector3.Up(), Math.PI / 2);
      chase.update(
        {
          position: { x: 10, y: 1, z: 20 },
          rotation: { x: yaw90.x, y: yaw90.y, z: yaw90.z, w: yaw90.w },
        },
        1 / 60,
      );
      expect(camera.position.x).toBeCloseTo(10 + defaultCameraConfig.chase.offset.z, 3);
      expect(camera.position.y).toBeCloseTo(1 + defaultCameraConfig.chase.offset.y, 3);
      expect(camera.position.z).toBeCloseTo(20, 3);

      // Facing -Z (180deg yaw around Y): local -Z offset must map to world +Z.
      chase.resetFilters();
      const yaw180 = Quaternion.RotationAxis(Vector3.Up(), Math.PI);
      chase.update(
        {
          position: { x: 0, y: 1, z: 0 },
          rotation: { x: yaw180.x, y: yaw180.y, z: yaw180.z, w: yaw180.w },
        },
        1 / 60,
      );
      expect(camera.position.x).toBeCloseTo(0, 3);
      expect(camera.position.y).toBeCloseTo(1 + defaultCameraConfig.chase.offset.y, 3);
      expect(camera.position.z).toBeCloseTo(-defaultCameraConfig.chase.offset.z, 3);
    } finally {
      scene.dispose();
      engine.dispose();
    }
  });
});

describe('AudioDebugMetrics visibility toggling and hidden skip', () => {
  it('shows and hides even when telemetry values have not changed', () => {
    const container = document.createElement('div');
    const metrics = new AudioDebugMetrics(container);

    const baseState = {
      state: 'running',
      visible: false,
      unlocked: true,
      listenerForward: { x: 0, y: 0, z: 1 },
      activeSounds: 5,
      busEffective: [{ id: 'master', effective: 0.8 }],
      vehicle: [{ id: 'rpm', value: 850 }],
    };

    metrics.update(baseState);
    expect(metrics.getVisible()).toBe(false);
    expect(container.style.display).toBe('none');

    // Toggle visible=true with identical telemetry values (F6 while parked).
    metrics.update({ ...baseState, visible: true });
    expect(metrics.getVisible()).toBe(true);
    expect(container.style.display).toBe('block');
    expect(container.textContent).toContain('bus.master');

    metrics.update({ ...baseState, visible: false });
    expect(metrics.getVisible()).toBe(false);
    expect(container.style.display).toBe('none');

    metrics.dispose();
    expect(container.innerHTML).toBe('');
  });
});

describe('AudioSettingsView visibility caching and disposal', () => {
  it('toggles visibility, updates cached labels, and removes listeners on dispose', () => {
    const container = document.createElement('div');
    const onSetBusVolume = vi.fn<(busId: string, volume: number) => void>();
    const onToggleBusMuted = vi.fn<(busId: string) => void>();
    const onToggleMasterMuted = vi.fn<() => void>();
    const onToggleSubtitles = vi.fn<() => void>();

    const view = new AudioSettingsView(container, {
      onSetBusVolume,
      onToggleBusMuted,
      onToggleMasterMuted,
      onToggleSubtitles,
    });

    const baseState = {
      busVolumes: {
        master: 0.8,
        engine: 0.9,
        vehicle: 0.7,
        tires: 1,
        road: 1,
        collisions: 1,
        environment: 0.6,
        narrative: 0.9,
        supernatural: 0.8,
        music: 0.7,
        ui: 0.8,
      },
      busMuted: {
        master: false,
        engine: false,
        vehicle: false,
        tires: false,
        road: false,
        collisions: false,
        environment: false,
        narrative: false,
        supernatural: false,
        music: false,
        ui: false,
      },
      masterMuted: false,
      subtitlesEnabled: true,
      visible: true,
    };

    view.update(baseState);
    expect(view.getVisible()).toBe(true);
    expect(container.querySelector('[data-bus="master"] [data-role="volume"]')?.textContent).toBe(
      '80%',
    );

    const stepDown = container.querySelector<HTMLButtonElement>(
      '[data-bus="engine"] [data-step="down"]',
    );
    stepDown?.click();
    expect(onSetBusVolume).toHaveBeenCalledWith('engine', expect.closeTo(0.8, 5));

    view.dispose();
    expect(view.getVisible()).toBe(false);
    expect(container.innerHTML).toBe('');
  });
});

describe('computeEngineDriveFactor high-speed torque taper', () => {
  it('delivers full torque up to 75% of max speed and tapers smoothly to 0', () => {
    expect(computeEngineDriveFactor(0, 50)).toBe(1);
    expect(computeEngineDriveFactor(30, 50)).toBe(1);
    expect(computeEngineDriveFactor(37.5, 50)).toBe(1);

    const mid = computeEngineDriveFactor(43.75, 50);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
    expect(mid).toBeCloseTo(0.25, 5);

    expect(computeEngineDriveFactor(50, 50)).toBe(0);
    expect(computeEngineDriveFactor(60, 50)).toBe(0);
  });
});
