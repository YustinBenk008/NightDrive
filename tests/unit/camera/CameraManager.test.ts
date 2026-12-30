import { describe, expect, it, vi } from 'vitest';
import type { Camera } from '@babylonjs/core/Cameras/camera';
import type { Scene } from '@babylonjs/core/scene';
import { CameraManager } from '@/camera/CameraManager';
import type { CameraManagerOptions } from '@/camera/CameraManager';
import { createCameraInputState } from '@/camera/CameraInputState';
import type { CameraInputState } from '@/camera/CameraInputState';
import type { CameraMode } from '@/camera/CameraMode';
import type { CameraBaseTransform } from '@/camera/CameraTransformComposer';
import type { DriverCameraMetrics } from '@/camera/DriverCameraController';
import type { CameraAccessibilityConfig } from '@/config/cameraConfig';
import { defaultCameraConfig } from '@/config/cameraConfig';
import type { VehicleMotionState } from '@/vehicle/VehicleMotionState';
import { zeroVehicleMotionState } from '@/vehicle/VehicleMotionState';

/**
 * CameraManager unit tests use only fakes — no Babylon scene, no WebGL. The
 * manager accepts structurally-typed controllers and a plain camera host so the
 * mode-transition state machine can be exercised without a renderer.
 */

/* ------------------------------------------------------------------ */
/* Fakes                                                              */
/* ------------------------------------------------------------------ */

class FakeCamera {
  readonly name: string;
  readonly position = { x: 0, y: 0, z: 0 };
  readonly rotationQuaternion = { x: 0, y: 0, z: 0, w: 1 };

  constructor(name: string) {
    this.name = name;
  }
}

class FakeDriverController {
  readonly camera: FakeCamera;
  readonly update =
    vi.fn<
      (
        input: CameraInputState,
        visualTransform: CameraBaseTransform,
        motionState: VehicleMotionState,
        dt: number,
        elapsed: number,
        accessibility: CameraAccessibilityConfig,
      ) => void
    >();
  readonly resetFilters = vi.fn<() => void>();
  readonly getMetricsSpy = vi.fn<() => DriverCameraMetrics>(() => baseDriverMetrics());
  readonly dispose = vi.fn<() => void>();

  constructor(camera: FakeCamera) {
    this.camera = camera;
  }

  getCamera(): Camera {
    return this.camera as unknown as Camera;
  }

  getMetrics(): DriverCameraMetrics {
    return this.getMetricsSpy();
  }
}

class FakeChaseController {
  readonly camera: FakeCamera;
  readonly update = vi.fn<(visualTransform: CameraBaseTransform, dt: number) => void>();
  readonly resetFilters = vi.fn<() => void>();
  readonly dispose = vi.fn<() => void>();

  constructor(camera: FakeCamera) {
    this.camera = camera;
  }

  getCamera(): Camera {
    return this.camera as unknown as Camera;
  }
}

class FakeDebugCameraController {
  readonly camera: FakeCamera;
  readonly activate = vi.fn<(canvas?: HTMLElement) => void>();
  readonly deactivate = vi.fn<() => void>();
  readonly dispose = vi.fn<() => void>();

  constructor(camera?: FakeCamera) {
    this.camera = camera ?? new FakeCamera('debugCam');
  }

  getCamera(): Camera {
    return this.camera as unknown as Camera;
  }
}

function createFakeInputManager(): {
  setMode: ((mode: CameraMode) => void) & ReturnType<typeof vi.fn>;
  isPointerLocked: (() => boolean) & ReturnType<typeof vi.fn>;
} {
  return {
    setMode: vi.fn(((_mode: CameraMode) => {}) as (mode: CameraMode) => void),
    isPointerLocked: vi.fn(() => false) as (() => boolean) & ReturnType<typeof vi.fn>,
  };
}

function baseDriverMetrics(): DriverCameraMetrics {
  return {
    mode: 'driver',
    currentYaw: 0,
    targetYaw: 0,
    currentPitch: 0,
    targetPitch: 0,
    seatPosition: { x: -0.32, y: 0.82, z: 0.56 },
    seatRotation: { x: 0, y: 0, z: 0, w: 1 },
    accelerationPitch: 0,
    brakingPitch: 0,
    curveRoll: 0,
    shakeMagnitude: 0,
    fov: 1.12,
    reducedMotion: false,
    vibrationEnabled: true,
    motionIntensity: 1,
    dynamicFovEnabled: true,
    smoothingBase: 14,
    smoothingMotion: 10,
    smoothingLook: 20,
    smoothingShake: 24,
    nearClip: 0.08,
    farClip: 500,
    cameraForwardX: 0,
    cameraForwardY: 0,
    cameraForwardZ: 1,
  };
}

function visualTransform(overrides: Partial<CameraBaseTransform> = {}): CameraBaseTransform {
  return {
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    ...overrides,
  };
}

function motionState(overrides: Partial<VehicleMotionState> = {}): VehicleMotionState {
  return { ...zeroVehicleMotionState(), ...overrides };
}

function pressCycle(): CameraInputState {
  const input = createCameraInputState();
  input.cycleMode = true;
  return input;
}

function pressDebug(): CameraInputState {
  const input = createCameraInputState();
  input.toggleDebug = true;
  return input;
}

interface ManagerHarness {
  manager: CameraManager;
  scene: { cameras: Camera[]; activeCamera: Camera | null };
  driver: FakeDriverController;
  chase: FakeChaseController;
  debug: FakeDebugCameraController;
  input: ReturnType<typeof createFakeInputManager>;
  gameCam: FakeCamera;
  debugCam: FakeCamera;
  canvas: HTMLCanvasElement;
}

function createManager(overrides: { isDevelopment?: boolean } = {}): ManagerHarness {
  const gameCam = new FakeCamera('gameCam');
  const debugCam = new FakeCamera('debugCam');
  const driver = new FakeDriverController(gameCam);
  const chase = new FakeChaseController(gameCam);
  const debug = new FakeDebugCameraController(debugCam);
  const input = createFakeInputManager();
  const canvas = document.createElement('canvas');
  const scene = { cameras: [] as Camera[], activeCamera: null as Camera | null };

  const options: CameraManagerOptions = {
    inputManager: input,
    canvas,
    driverController: driver,
    chaseController: chase,
    ...(overrides.isDevelopment !== undefined ? { isDevelopment: overrides.isDevelopment } : {}),
  };

  const manager = new CameraManager(scene as unknown as Scene, defaultCameraConfig, debug, options);
  return { manager, scene, driver, chase, debug, input, gameCam, debugCam, canvas };
}

const FRAME_DT = 1 / 60;

/* ------------------------------------------------------------------ */
/* Tests                                                              */
/* ------------------------------------------------------------------ */

describe('CameraManager — initial state', () => {
  it('starts in driver mode with the game camera active', () => {
    const { manager, scene, gameCam, debugCam } = createManager();
    expect(manager.getMode()).toBe('driver');
    expect(scene.cameras).toHaveLength(2);
    expect(scene.cameras).toContain(gameCam as unknown as Camera);
    expect(scene.cameras).toContain(debugCam as unknown as Camera);
    expect(scene.activeCamera).toBe(gameCam as unknown as Camera);
  });
});

describe('CameraManager — driver/chase cycling (C)', () => {
  it('round-trips driver -> chase -> driver and keeps the game camera active', () => {
    const { manager, scene, gameCam } = createManager();

    manager.update(pressCycle(), visualTransform(), motionState(), FRAME_DT, 0);
    expect(manager.getMode()).toBe('chase');
    expect(scene.activeCamera).toBe(gameCam as unknown as Camera);

    manager.update(pressCycle(), visualTransform(), motionState(), FRAME_DT, 0);
    expect(manager.getMode()).toBe('driver');
    expect(scene.activeCamera).toBe(gameCam as unknown as Camera);
  });

  it('updates only the active game controller each frame', () => {
    const { manager, driver, chase } = createManager();

    manager.update(createCameraInputState(), visualTransform(), motionState(), FRAME_DT, 0);
    expect(driver.update).toHaveBeenCalledTimes(1);
    expect(chase.update).not.toHaveBeenCalled();

    manager.update(pressCycle(), visualTransform(), motionState(), FRAME_DT, 0);
    expect(driver.update).toHaveBeenCalledTimes(1);
    expect(chase.update).toHaveBeenCalledTimes(1);

    manager.update(pressDebug(), visualTransform(), motionState(), FRAME_DT, 0);
    expect(driver.update).toHaveBeenCalledTimes(1);
    expect(chase.update).toHaveBeenCalledTimes(1);
  });
});

describe('CameraManager — debug mode (F4)', () => {
  it('ignores the debug pulse when development is disabled', () => {
    const { manager, scene, debug, gameCam } = createManager({ isDevelopment: false });

    manager.update(pressDebug(), visualTransform(), motionState(), FRAME_DT, 0);
    expect(manager.getMode()).toBe('driver');
    expect(debug.activate).not.toHaveBeenCalled();
    expect(scene.activeCamera).toBe(gameCam as unknown as Camera);
  });

  it('enters debug when development is enabled and attaches the debug controls', () => {
    const { manager, scene, debug, debugCam, canvas } = createManager();

    manager.update(pressDebug(), visualTransform(), motionState(), FRAME_DT, 0);
    expect(manager.getMode()).toBe('debug');
    expect(debug.activate).toHaveBeenCalledTimes(1);
    expect(debug.activate).toHaveBeenCalledWith(canvas);
    expect(scene.activeCamera).toBe(debugCam as unknown as Camera);
  });

  it('restores the previous game mode (chase) when leaving debug', () => {
    const { manager, scene, debug, gameCam, debugCam } = createManager();

    manager.update(pressCycle(), visualTransform(), motionState(), FRAME_DT, 0);
    expect(manager.getMode()).toBe('chase');

    manager.update(pressDebug(), visualTransform(), motionState(), FRAME_DT, 0);
    expect(manager.getMode()).toBe('debug');
    expect(scene.activeCamera).toBe(debugCam as unknown as Camera);

    manager.update(pressDebug(), visualTransform(), motionState(), FRAME_DT, 0);
    expect(manager.getMode()).toBe('chase');
    expect(debug.deactivate).toHaveBeenCalledTimes(1);
    expect(scene.activeCamera).toBe(gameCam as unknown as Camera);
  });

  it('restores the previous game mode (driver) when leaving debug', () => {
    const { manager, scene, gameCam, debugCam } = createManager();

    manager.update(pressDebug(), visualTransform(), motionState(), FRAME_DT, 0);
    expect(scene.activeCamera).toBe(debugCam as unknown as Camera);

    manager.update(pressDebug(), visualTransform(), motionState(), FRAME_DT, 0);
    expect(manager.getMode()).toBe('driver');
    expect(scene.activeCamera).toBe(gameCam as unknown as Camera);
  });
});

describe('CameraManager — input propagation', () => {
  it('propagates every mode change to the camera input manager', () => {
    const { manager, input } = createManager();

    manager.update(pressCycle(), visualTransform(), motionState(), FRAME_DT, 0);
    expect(input.setMode).toHaveBeenCalledTimes(1);
    expect(input.setMode).toHaveBeenLastCalledWith('chase');

    manager.update(pressCycle(), visualTransform(), motionState(), FRAME_DT, 0);
    expect(input.setMode).toHaveBeenLastCalledWith('driver');

    manager.update(pressDebug(), visualTransform(), motionState(), FRAME_DT, 0);
    expect(input.setMode).toHaveBeenLastCalledWith('debug');

    manager.update(pressDebug(), visualTransform(), motionState(), FRAME_DT, 0);
    expect(input.setMode).toHaveBeenLastCalledWith('driver');
  });

  it('releases pointer lock only when leaving driver mode', () => {
    const exitPointerLock = vi.fn<() => void>();
    Object.defineProperty(document, 'exitPointerLock', {
      configurable: true,
      writable: true,
      value: exitPointerLock,
    });
    const { manager } = createManager();

    // driver -> chase releases the lock.
    manager.update(pressCycle(), visualTransform(), motionState(), FRAME_DT, 0);
    expect(exitPointerLock).toHaveBeenCalledTimes(1);

    // chase -> driver does not (we are entering, not leaving, driver).
    manager.update(pressCycle(), visualTransform(), motionState(), FRAME_DT, 0);
    expect(exitPointerLock).toHaveBeenCalledTimes(1);

    // driver -> debug also releases it.
    manager.update(pressDebug(), visualTransform(), motionState(), FRAME_DT, 0);
    expect(exitPointerLock).toHaveBeenCalledTimes(2);
  });
});

describe('CameraManager — isolation', () => {
  it('does not mutate the motion state or visual transform it is given', () => {
    const { manager } = createManager();
    const motion = motionState({
      speedMetersPerSecond: 12,
      speedKilometersPerHour: 43,
      forwardSpeed: 12,
      lateralSpeed: 1.2,
      longitudinalAcceleration: 2.5,
      steeringAngle: 0.1,
      averageSuspensionCompression: 0.6,
      groundedWheelCount: 4,
      handbrake: false,
      direction: 'forward',
    });
    const visual = visualTransform({
      position: { x: 4, y: 1.2, z: 10 },
      rotation: { x: 0, y: 0.1, z: 0, w: 1 },
    });
    const motionBefore = { ...motion };
    const visualBefore = {
      ...visual,
      position: { ...visual.position },
      rotation: { ...visual.rotation },
    };

    manager.update(createCameraInputState(), visual, motion, FRAME_DT, 3);
    manager.update(pressCycle(), visual, motion, FRAME_DT, 3);
    manager.update(pressDebug(), visual, motion, FRAME_DT, 3);

    expect(motion).toEqual(motionBefore);
    expect(visual).toEqual(visualBefore);
  });

  it('resetFilters resets every controller without changing the mode', () => {
    const { manager, driver, chase } = createManager();

    manager.update(pressCycle(), visualTransform(), motionState(), FRAME_DT, 0);
    manager.resetFilters();

    expect(driver.resetFilters).toHaveBeenCalledTimes(1);
    expect(chase.resetFilters).toHaveBeenCalledTimes(1);
    expect(manager.getMode()).toBe('chase');
  });

  it('dispose releases the game controllers but not the injected debug camera', () => {
    const { manager, driver, chase, debug } = createManager();

    manager.dispose();

    expect(driver.dispose).toHaveBeenCalledTimes(1);
    expect(chase.dispose).toHaveBeenCalledTimes(1);
    expect(debug.dispose).not.toHaveBeenCalled();
  });
});

describe('CameraManager — accessibility and metrics', () => {
  it('toggles reduced motion and vibration from M/N pulses and forwards them', () => {
    const { manager, driver } = createManager();
    expect(manager.getMetrics().reducedMotion).toBe(false);
    expect(manager.getMetrics().vibrationEnabled).toBe(true);

    const m = createCameraInputState();
    m.toggleReducedMotion = true;
    manager.update(m, visualTransform(), motionState(), FRAME_DT, 0);
    expect(manager.getMetrics().reducedMotion).toBe(true);
    expect(driver.update).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.anything(),
      expect.anything(),
      FRAME_DT,
      0,
      expect.objectContaining({ reducedMotion: true }),
    );

    const n = createCameraInputState();
    n.toggleVibration = true;
    manager.update(n, visualTransform(), motionState(), FRAME_DT, 0);
    expect(manager.getMetrics().vibrationEnabled).toBe(false);
  });

  it('getMetrics reports the live mode and pointer-lock state', () => {
    const { manager, input } = createManager();

    expect(manager.getMetrics().mode).toBe('driver');

    manager.update(pressDebug(), visualTransform(), motionState(), FRAME_DT, 0);
    expect(manager.getMetrics().mode).toBe('debug');
    expect(input.isPointerLocked).toHaveBeenCalled();
    expect(manager.getMetrics().pointerLocked).toBe(false);
  });

  it('getDriverMetrics forwards the driver controller telemetry (incl. +z forward)', () => {
    const { manager, driver } = createManager();

    const metrics = manager.getDriverMetrics();
    expect(driver.getMetricsSpy).toHaveBeenCalled();
    expect(metrics.mode).toBe('driver');
    // Base metrics default to +z forward, matching the camera orientation fix.
    expect(metrics.cameraForwardX).toBeCloseTo(0, 6);
    expect(metrics.cameraForwardY).toBeCloseTo(0, 6);
    expect(metrics.cameraForwardZ).toBeCloseTo(1, 6);
  });

  it('deactivates the debug camera when cycling modes out of debug', () => {
    const { manager, debug, scene, gameCam } = createManager();

    manager.update(pressDebug(), visualTransform(), motionState(), FRAME_DT, 0);
    expect(manager.getMode()).toBe('debug');

    manager.update(pressCycle(), visualTransform(), motionState(), FRAME_DT, 0);
    expect(debug.deactivate).toHaveBeenCalledTimes(1);
    expect(manager.getMode()).toBe('driver');
    expect(scene.activeCamera).toBe(gameCam as unknown as Camera);
  });

  it('persists and restores accessibility toggles when storage is provided', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (key: string): string | null => store.get(key) ?? null,
      setItem: (key: string, value: string): void => {
        store.set(key, value);
      },
    };

    const makeWithStorage = (): CameraManager => {
      const gameCam = new FakeCamera('gameCam');
      const debug = new FakeDebugCameraController();
      const scene = { cameras: [] as Camera[], activeCamera: null as Camera | null };
      return new CameraManager(scene as unknown as Scene, defaultCameraConfig, debug, {
        inputManager: createFakeInputManager(),
        canvas: document.createElement('canvas'),
        driverController: new FakeDriverController(gameCam),
        chaseController: new FakeChaseController(gameCam),
        storage,
      });
    };

    const first = makeWithStorage();
    const toggle = createCameraInputState();
    toggle.toggleReducedMotion = true;
    toggle.toggleVibration = true;
    first.update(toggle, visualTransform(), motionState(), FRAME_DT, 0);
    expect(first.getMetrics().reducedMotion).toBe(true);
    expect(first.getMetrics().vibrationEnabled).toBe(false);

    const restored = makeWithStorage();
    expect(restored.getMetrics().reducedMotion).toBe(true);
    expect(restored.getMetrics().vibrationEnabled).toBe(false);
  });
});
