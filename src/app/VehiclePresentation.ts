import type { Scene } from '@babylonjs/core/scene';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { CameraBaseTransform } from '@/camera/CameraTransformComposer';
import type { CameraInputState } from '@/camera/CameraInputState';
import type { CameraMode } from '@/camera/CameraMode';
import type { PhysicsStepResult } from '@/physics/PhysicsStepController';
import type { VehicleMotionState } from '@/vehicle/VehicleMotionState';
import type { WheelStateData } from '@/vehicle/WheelState';
import type { DriverCameraConfig } from '@/config/cameraConfig';
import type { CabinConfig } from '@/config/cabinConfig';
import type { VehicleConfig } from '@/config/vehicleConfig';
import type { CameraOverlayState } from '@/ui/CameraControlsOverlay';
import { WheelVisualSynchronizer } from '@/rendering/vehicle/WheelVisualSynchronizer';
import { VehicleCabinVisual } from '@/rendering/vehicle/VehicleCabinVisual';
import { SteeringWheelVisual } from '@/rendering/vehicle/SteeringWheelVisual';
import { InstrumentClusterVisual } from '@/rendering/vehicle/InstrumentClusterVisual';
import { DefaultEstimatedEngineSpeed } from '@/rendering/vehicle/EstimatedEngineSpeedSource';
import { CameraInputManager } from '@/camera/CameraInputManager';
import { CameraManager } from '@/camera/CameraManager';
import type { CameraStorageLike } from '@/camera/CameraManager';
import { DriverCameraController } from '@/camera/DriverCameraController';
import { ChaseCameraController } from '@/camera/ChaseCameraController';
import { DebugCameraController } from '@/rendering/camera/DebugCameraController';
import { CameraControlsOverlay } from '@/ui/CameraControlsOverlay';
import { CabinDebugRenderer } from '@/debug/CabinDebugRenderer';

/* ------------------------------------------------------------------ */
/* Minimal interfaces for dependency injection (testability)          */
/* ------------------------------------------------------------------ */

/** Vehicle data that the presentation reads each frame. */
export interface PresentationVehicle {
  getVisualTransform(): CameraBaseTransform;
  getMotionState(): VehicleMotionState;
  getWheelStates(): readonly WheelStateData[];
}

export interface WheelVisualsLike {
  update(states: readonly WheelStateData[]): void;
  setVisible(visible: boolean): void;
  dispose(): void;
}

export interface CabinVisualLike {
  setDriverVisibility(isDriver: boolean): void;
  update(motion?: VehicleMotionState, input?: unknown, dt?: number): void;
  dispose(): void;
}

export interface SteeringWheelLike {
  update(steeringAngle: number, dt: number): void;
  dispose(): void;
}

export interface InstrumentClusterLike {
  update(motion: VehicleMotionState, estimatedRpm: number, dt: number): void;
  dispose(): void;
}

export interface EngineSpeedSourceLike {
  getEstimatedRpm(motion: VehicleMotionState, throttle: number): number;
}

export interface CameraInputManagerLike {
  poll(): CameraInputState;
  setMode(mode: CameraMode): void;
  isPointerLocked(): boolean;
  dispose(): void;
}

export interface OverlayLike {
  update(state: CameraOverlayState): void;
  dispose(): void;
}

export interface CameraManagerLike {
  update(
    input: CameraInputState,
    visualTransform: CameraBaseTransform,
    motionState: VehicleMotionState,
    dt: number,
    elapsed: number,
  ): void;
  getMetrics(): {
    mode: CameraMode;
    pointerLocked: boolean;
    reducedMotion: boolean;
    vibrationEnabled: boolean;
  };
  getDriverMetrics(): {
    cameraForwardX: number;
    cameraForwardY: number;
    cameraForwardZ: number;
  };
  getActiveCameraTransform(): {
    position: { x: number; y: number; z: number };
    rotation: { x: number; y: number; z: number; w: number };
  };
  resetFilters(): void;
  dispose(): void;
}

export interface CabinDebugRendererLike {
  toggle(): void;
  isEnabled(): boolean;
  update(): void;
  dispose(): void;
}

/** All injectable dependencies for VehiclePresentation. */
export interface VehiclePresentationDeps {
  readonly vehicle: PresentationVehicle;
  readonly wheelVisuals: WheelVisualsLike;
  readonly cabinVisual: CabinVisualLike;
  readonly steeringWheel: SteeringWheelLike;
  readonly instrumentCluster: InstrumentClusterLike;
  readonly engineSpeedSource: EngineSpeedSourceLike;
  readonly cameraInputManager: CameraInputManagerLike;
  readonly overlay: OverlayLike | null;
  readonly cameraManager: CameraManagerLike;
  readonly cabinDebug: CabinDebugRendererLike;
  readonly debugCamera?: { dispose(): void };
}

/* ------------------------------------------------------------------ */
/* Production configuration                                           */
/* ------------------------------------------------------------------ */

export interface VehiclePresentationConfig {
  readonly vehicle: VehicleConfig;
  readonly cabin: CabinConfig;
  readonly camera: DriverCameraConfig;
}

const RAD_TO_DEG = 180 / Math.PI;

/* ------------------------------------------------------------------ */
/* Presentation class                                                 */
/* ------------------------------------------------------------------ */

/**
 * Owns the first-person driver presentation: cabin visuals, instruments,
 * steering wheel, camera system, and debug overlays. Wires everything
 * together so GameApplication only needs to call `update()` once per frame.
 *
 * Accepts injectable dependencies (no Babylon calls in the class body)
 * so it can be unit-tested with plain fakes. The companion
 * {@link createVehiclePresentation} factory builds real Babylon-backed
 * dependencies for production use.
 */
export class VehiclePresentation {
  private readonly deps: VehiclePresentationDeps;
  private disposed = false;
  private lastCameraInput: CameraInputState | null = null;
  private lastMode: CameraMode = 'driver';
  private lastReducedMotion = false;

  constructor(deps: VehiclePresentationDeps) {
    this.deps = deps;
  }

  /**
   * Orchestrates a single frame of the driver presentation. Call this
   * **after** the fixed-step physics loop, interpolation, and headlight
   * updates in GameApplication.
   *
   * Per-frame order:
   *   1. Poll camera input
   *   2. Toggle cabin debug on F5 pulse
   *   3. Update wheel visuals
   *   4. Update cabin visual
   *   5. Update steering wheel
   *   6. Update instrument cluster
   *   7. Update camera manager
   *   8. Toggle cabin visibility based on camera mode
   *   9. Update overlay
   *  10. Update cabin debug (if enabled)
   */
  update(_physResult: PhysicsStepResult, dt: number, elapsed: number, throttle = 0): void {
    const d = this.deps;

    // 1. Poll camera input
    const cameraInput = d.cameraInputManager.poll();
    this.lastCameraInput = cameraInput;

    // 2. Toggle cabin debug on F5 (anchor debug) pulse
    if (cameraInput.toggleAnchorDebug) {
      d.cabinDebug.toggle();
    }

    // 3. Update wheel visuals
    d.wheelVisuals.update(d.vehicle.getWheelStates());

    // 4. Update cabin visual
    const motion = d.vehicle.getMotionState();
    d.cabinVisual.update(motion, undefined, dt);

    // 5. Update steering wheel (physics emits radians; steering wheel math expects degrees)
    d.steeringWheel.update(motion.steeringAngle * RAD_TO_DEG, dt);

    // 6. Update instrument cluster
    const rpm = d.engineSpeedSource.getEstimatedRpm(motion, throttle);
    d.instrumentCluster.update(motion, rpm, dt);

    // 7. Update camera manager
    const visualTransform = d.vehicle.getVisualTransform();
    d.cameraManager.update(cameraInput, visualTransform, motion, dt, elapsed);

    // 8. Toggle cabin visibility based on camera mode
    const metrics = d.cameraManager.getMetrics();
    this.lastMode = metrics.mode;
    this.lastReducedMotion = metrics.reducedMotion;
    d.cabinVisual.setDriverVisibility(metrics.mode === 'driver');

    // 9. Update overlay
    d.overlay?.update({
      mode: metrics.mode,
      pointerLocked: d.cameraInputManager.isPointerLocked(),
      reducedMotion: metrics.reducedMotion,
      vibrationEnabled: metrics.vibrationEnabled,
      error: null,
    });

    // 10. Update cabin debug renderer (if enabled)
    if (d.cabinDebug.isEnabled()) {
      d.cabinDebug.update();
    }
  }

  /**
   * Returns merged camera + motion metrics for the debug panel.
   * Keys are prefixed with `cam` to distinguish from vehicle metrics.
   */
  getCameraMetrics(): Record<string, unknown> {
    const managerMetrics = this.deps.cameraManager.getMetrics();
    const driverMetrics = this.deps.cameraManager.getDriverMetrics();
    return {
      cameraMode: managerMetrics.mode,
      pointerLocked: managerMetrics.pointerLocked,
      reducedMotion: managerMetrics.reducedMotion,
      vibrationEnabled: managerMetrics.vibrationEnabled,
      cameraForwardX: driverMetrics.cameraForwardX,
      cameraForwardY: driverMetrics.cameraForwardY,
      cameraForwardZ: driverMetrics.cameraForwardZ,
    };
  }

  /** Current camera mode (driver/chase/debug). */
  getCameraMode(): CameraMode {
    return this.lastMode;
  }

  /** Reduced-motion accessibility flag, read once per frame. */
  getReducedMotion(): boolean {
    return this.lastReducedMotion;
  }

  /** The camera input consumed this frame (audio reads its pulses). */
  getLastCameraInput(): CameraInputState | null {
    return this.lastCameraInput;
  }

  /** World transform of the active camera, for the audio listener. */
  getActiveCameraTransform(): {
    position: { x: number; y: number; z: number };
    rotation: { x: number; y: number; z: number; w: number };
  } {
    return this.deps.cameraManager.getActiveCameraTransform();
  }

  /** Resets all camera filters for a clean transition. */
  resetFilters(): void {
    this.deps.cameraManager.resetFilters();
  }

  /** Releases every owned component. Idempotent. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    const d = this.deps;
    d.wheelVisuals.dispose();
    d.steeringWheel.dispose();
    d.instrumentCluster.dispose();
    d.cabinVisual.dispose();
    d.cameraInputManager.dispose();
    d.overlay?.dispose();
    d.cameraManager.dispose();
    d.debugCamera?.dispose();
    d.cabinDebug.dispose();
  }
}

function getSafeBrowserStorage(): CameraStorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Production factory                                                 */
/* ------------------------------------------------------------------ */

/**
 * Creates a fully-wired VehiclePresentation with real Babylon-backed
 * components. Called by GameApplication after scene + vehicle setup.
 */
export function createVehiclePresentation(
  scene: Scene,
  vehicleRoot: TransformNode,
  vehicle: PresentationVehicle,
  config: VehiclePresentationConfig,
  canvas: HTMLElement,
  cameraControlsContainer?: HTMLElement,
  isDevelopment?: boolean,
): VehiclePresentation {
  // Wheel visuals
  const wheelVisuals = new WheelVisualSynchronizer(scene, config.vehicle, () =>
    vehicle.getVisualTransform(),
  );

  // Cabin (owns the shared material set)
  const cabinVisual = new VehicleCabinVisual(scene, vehicleRoot, config.cabin, wheelVisuals);
  const materials = cabinVisual.materialSet;

  // Instruments (reuse cabin materials instead of duplicating them)
  const steeringWheel = new SteeringWheelVisual(
    scene,
    cabinVisual.anchors.get('steeringWheel'),
    { metal: materials.metal, dashboard: materials.dashboard },
    config.cabin.steering,
  );
  const instrumentCluster = new InstrumentClusterVisual(
    scene,
    cabinVisual.anchors,
    {
      dashboard: materials.dashboard,
      amberInstrument: materials.amberInstrument,
      greenIndicator: materials.greenIndicator,
      redWarning: materials.redWarning,
      metal: materials.metal,
    },
    { speedometer: config.cabin.speedometer, tachometer: config.cabin.tachometer },
  );
  const engineSpeedSource = new DefaultEstimatedEngineSpeed();

  // Camera system
  const cameraInputManagerOptions: { isDevelopment?: boolean } =
    isDevelopment !== undefined ? { isDevelopment } : {};
  const cameraInputManager = new CameraInputManager(canvas, cameraInputManagerOptions);
  const driverController = new DriverCameraController(scene, config.camera);
  const chaseController = new ChaseCameraController(driverController.getCamera(), config.camera);
  const debugController = new DebugCameraController(scene);
  const storage = getSafeBrowserStorage();
  const managerOptions: {
    inputManager: CameraInputManager;
    canvas: HTMLElement;
    driverController: DriverCameraController;
    chaseController: ChaseCameraController;
    isDevelopment?: boolean;
    storage?: CameraStorageLike | null;
  } = {
    inputManager: cameraInputManager,
    canvas,
    driverController,
    chaseController,
    storage,
  };
  if (isDevelopment !== undefined) {
    managerOptions.isDevelopment = isDevelopment;
  }
  const cameraManager = new CameraManager(scene, config.camera, debugController, managerOptions);

  // Overlay
  let overlay: OverlayLike | null = null;
  if (cameraControlsContainer) {
    const rawOverlay = new CameraControlsOverlay(cameraControlsContainer, {
      onToggleReducedMotion: (): void => {
        /* handled by CameraInputManager B key */
      },
      onToggleVibration: (): void => {
        /* handled by CameraInputManager N key */
      },
    });
    overlay = {
      update: (state: CameraOverlayState): void => rawOverlay.update(state),
      dispose: (): void => {
        /* CameraControlsOverlay owns only DOM, no WebGL cleanup */
      },
    };
  }

  // Debug renderer
  const cabinDebug = new CabinDebugRenderer(scene, cabinVisual);

  return new VehiclePresentation({
    vehicle,
    wheelVisuals,
    cabinVisual,
    steeringWheel,
    instrumentCluster,
    engineSpeedSource,
    cameraInputManager,
    overlay,
    cameraManager,
    cabinDebug,
    debugCamera: debugController,
  });
}
