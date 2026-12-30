import type { Camera } from '@babylonjs/core/Cameras/camera';
import type { Scene } from '@babylonjs/core/scene';
import type { CameraInputState } from '@/camera/CameraInputState';
import type { CameraMode } from '@/camera/CameraMode';
import type { CameraBaseTransform } from '@/camera/CameraTransformComposer';
import type { DriverCameraMetrics } from '@/camera/DriverCameraController';
import type { CameraAccessibilityConfig, DriverCameraConfig } from '@/config/cameraConfig';
import type { VehicleMotionState } from '@/vehicle/VehicleMotionState';

/* ------------------------------------------------------------------ */
/* Minimal interfaces for dependency injection (testability)          */
/* ------------------------------------------------------------------ */

export interface DriverController {
  getCamera(): Camera;
  getMetrics(): DriverCameraMetrics;
  update(
    input: CameraInputState,
    visualTransform: CameraBaseTransform,
    motionState: VehicleMotionState,
    dt: number,
    elapsed: number,
    accessibility: CameraAccessibilityConfig,
  ): void;
  resetFilters(): void;
  dispose(): void;
}

export interface ChaseController {
  getCamera(): Camera;
  update(visualTransform: CameraBaseTransform, dt: number): void;
  resetFilters(): void;
  dispose(): void;
}

export interface DebugController {
  getCamera(): Camera;
  activate(canvas?: HTMLElement): void;
  deactivate(): void;
  dispose(): void;
}

export interface InputManager {
  setMode(mode: CameraMode): void;
  isPointerLocked(): boolean;
}

export interface CameraStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface CameraManagerOptions {
  readonly inputManager: InputManager;
  readonly canvas: HTMLElement;
  readonly driverController: DriverController;
  readonly chaseController: ChaseController;
  readonly isDevelopment?: boolean;
  readonly storage?: CameraStorageLike | null;
  readonly storageKey?: string;
}

interface CameraManagerMetrics {
  readonly mode: CameraMode;
  readonly pointerLocked: boolean;
  readonly reducedMotion: boolean;
  readonly vibrationEnabled: boolean;
  readonly [key: string]: unknown;
}

const DEFAULT_ACCESSIBILITY_STORAGE_KEY = 'nightdrive:camera:accessibility';

/**
 * Centralises mode transitions and the active Babylon camera. Owns the
 * accessibility state toggled by B/N pulses (and optional storage persistence)
 * and forwards it to the active game controller each frame.
 *
 * Modes: `driver` (default) → `chase` (C key) → `debug` (F4, dev only).
 * Debug toggles between the previous game mode and debug.
 */
export class CameraManager {
  private mode: CameraMode = 'driver';
  private previousGameMode: CameraMode = 'driver';
  private readonly isDevelopment: boolean;
  private readonly scene: Scene;
  private readonly inputManager: InputManager;
  private readonly canvas: HTMLElement;
  private readonly driver: DriverController;
  private readonly chase: ChaseController;
  private readonly debug: DebugController;
  private readonly storage: CameraStorageLike | null;
  private readonly storageKey: string;
  private accessibility: CameraAccessibilityConfig = {
    reducedMotion: false,
    motionIntensity: 1,
    vibrationEnabled: true,
    dynamicFovEnabled: true,
  };

  constructor(
    scene: Scene,
    _config: DriverCameraConfig,
    debug: DebugController,
    options: CameraManagerOptions,
  ) {
    this.scene = scene;
    this.debug = debug;
    this.inputManager = options.inputManager;
    this.canvas = options.canvas;
    this.driver = options.driverController;
    this.chase = options.chaseController;
    this.isDevelopment = options.isDevelopment ?? true;
    this.storage = options.storage ?? null;
    this.storageKey = options.storageKey ?? DEFAULT_ACCESSIBILITY_STORAGE_KEY;
    this.loadAccessibility();

    scene.cameras = [this.driver.getCamera(), this.debug.getCamera()] as Camera[];
    scene.activeCamera = this.driver.getCamera();
  }

  getMode(): CameraMode {
    return this.mode;
  }

  update(
    input: CameraInputState,
    visualTransform: CameraBaseTransform,
    motionState: VehicleMotionState,
    dt: number,
    elapsed: number,
  ): void {
    if (input.cycleMode) {
      this.cycleGameMode();
    }
    if (input.toggleDebug) {
      this.toggleDebug();
    }
    let accessibilityChanged = false;
    if (input.toggleReducedMotion) {
      this.accessibility = {
        ...this.accessibility,
        reducedMotion: !this.accessibility.reducedMotion,
      };
      accessibilityChanged = true;
    }
    if (input.toggleVibration) {
      this.accessibility = {
        ...this.accessibility,
        vibrationEnabled: !this.accessibility.vibrationEnabled,
      };
      accessibilityChanged = true;
    }
    if (accessibilityChanged) {
      this.saveAccessibility();
    }

    switch (this.mode) {
      case 'driver':
        this.driver.update(input, visualTransform, motionState, dt, elapsed, this.accessibility);
        break;
      case 'chase':
        this.chase.update(visualTransform, dt);
        break;
      case 'debug':
        break;
    }
  }

  getMetrics(): CameraManagerMetrics {
    return {
      mode: this.mode,
      pointerLocked: this.inputManager.isPointerLocked(),
      reducedMotion: this.accessibility.reducedMotion,
      vibrationEnabled: this.accessibility.vibrationEnabled,
    };
  }

  /** World position + rotation of the active camera (drives the audio listener). */
  getActiveCameraTransform(): {
    position: { x: number; y: number; z: number };
    rotation: { x: number; y: number; z: number; w: number };
  } {
    const camera = this.scene.activeCamera;
    if (!camera) {
      return { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } };
    }
    const position = camera.globalPosition;
    const rotation = camera.absoluteRotation;
    return {
      position: { x: position.x, y: position.y, z: position.z },
      rotation: { x: rotation.x, y: rotation.y, z: rotation.z, w: rotation.w },
    };
  }

  /** Raw driver-camera telemetry (including the +z forward vector). */
  getDriverMetrics(): DriverCameraMetrics {
    return this.driver.getMetrics();
  }

  resetFilters(): void {
    this.driver.resetFilters();
    this.chase.resetFilters();
  }

  dispose(): void {
    this.driver.dispose();
    this.chase.dispose();
  }

  private cycleGameMode(): void {
    const leavingDriver = this.mode === 'driver';
    if (this.mode === 'debug') {
      this.debug.deactivate();
    }
    this.previousGameMode = this.mode === 'debug' ? this.previousGameMode : this.mode;
    this.mode = this.mode === 'driver' ? 'chase' : 'driver';
    this.activateGameCamera();
    if (leavingDriver) {
      this.releasePointerLock();
    }
    this.inputManager.setMode(this.mode);
  }

  private toggleDebug(): void {
    if (!this.isDevelopment) return;

    if (this.mode === 'debug') {
      this.mode = this.previousGameMode;
      this.debug.deactivate();
      this.activateGameCamera();
    } else {
      this.previousGameMode = this.mode;
      this.mode = 'debug';
      this.debug.activate(this.canvas);
      this.scene.activeCamera = this.debug.getCamera();
    }

    if (this.mode !== 'driver') {
      this.releasePointerLock();
    }
    this.inputManager.setMode(this.mode);
  }

  private activateGameCamera(): void {
    this.scene.activeCamera = this.driver.getCamera();
  }

  private releasePointerLock(): void {
    if (typeof document !== 'undefined' && document.exitPointerLock) {
      document.exitPointerLock();
    }
  }

  private loadAccessibility(): void {
    if (!this.storage) return;
    try {
      const raw = this.storage.getItem(this.storageKey);
      if (!raw) return;
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed !== 'object' || parsed === null) return;
      const record = parsed as Record<string, unknown>;
      this.accessibility = {
        ...this.accessibility,
        ...(typeof record['reducedMotion'] === 'boolean'
          ? { reducedMotion: record['reducedMotion'] }
          : {}),
        ...(typeof record['vibrationEnabled'] === 'boolean'
          ? { vibrationEnabled: record['vibrationEnabled'] }
          : {}),
      };
    } catch {
      // Ignore corrupt or unavailable storage.
    }
  }

  private saveAccessibility(): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(
        this.storageKey,
        JSON.stringify({
          reducedMotion: this.accessibility.reducedMotion,
          vibrationEnabled: this.accessibility.vibrationEnabled,
        }),
      );
    } catch {
      // Ignore storage quota or security errors.
    }
  }
}
