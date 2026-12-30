import { describe, expect, it, vi } from 'vitest';
import { VehiclePresentation } from '@/app/VehiclePresentation';
import type { VehiclePresentationDeps } from '@/app/VehiclePresentation';
import { createCameraInputState } from '@/camera/CameraInputState';
import type { CameraBaseTransform } from '@/camera/CameraTransformComposer';
import type { CameraMode } from '@/camera/CameraMode';
import type { PhysicsStepResult } from '@/physics/PhysicsStepController';
import type { VehicleMotionState } from '@/vehicle/VehicleMotionState';
import { zeroVehicleMotionState } from '@/vehicle/VehicleMotionState';

/* ------------------------------------------------------------------ */
/* Fakes                                                              */
/* ------------------------------------------------------------------ */

/* eslint-disable @typescript-eslint/explicit-function-return-type */
function createFakeDeps() {
  const callOrder: string[] = [];
  const deps = {
    callOrder,

    vehicle: {
      getVisualTransform: (): CameraBaseTransform => FAKE_VISUAL_TRANSFORM,
      getMotionState: (): VehicleMotionState => motionState(),
      getWheelStates: (): readonly WheelStateData[] => [],
    },

    wheelVisuals: {
      update: vi.fn().mockImplementation(() => {
        callOrder.push('wheels');
      }),
      setVisible: vi.fn(),
      dispose: vi.fn(),
    },

    cabinVisual: {
      setDriverVisibility: vi.fn(),
      update: vi.fn().mockImplementation(() => {
        callOrder.push('cabin');
      }),
      dispose: vi.fn(),
    },

    steeringWheel: {
      update: vi.fn().mockImplementation(() => {
        callOrder.push('steering');
      }),
      dispose: vi.fn(),
    },

    instrumentCluster: {
      update: vi.fn().mockImplementation(() => {
        callOrder.push('instruments');
      }),
      dispose: vi.fn(),
    },

    engineSpeedSource: {
      getEstimatedRpm: vi.fn(() => 800),
    },

    cameraInputManager: {
      poll: vi.fn().mockImplementation(() => {
        callOrder.push('poll');
        return createCameraInputState();
      }),
      setMode: vi.fn(),
      isPointerLocked: vi.fn(() => false),
      dispose: vi.fn(),
    },

    overlay: {
      update: vi.fn().mockImplementation(() => {
        callOrder.push('overlay');
      }),
      dispose: vi.fn(),
    },

    cameraManager: {
      update: vi.fn().mockImplementation(() => {
        callOrder.push('camera');
      }),
      getMetrics: vi.fn(() => ({
        mode: 'driver' as CameraMode,
        pointerLocked: false,
        reducedMotion: false,
        vibrationEnabled: true,
      })),
      getDriverMetrics: vi.fn(() => ({
        cameraForwardX: 0,
        cameraForwardY: 0,
        cameraForwardZ: 1,
      })),
      resetFilters: vi.fn(),
      dispose: vi.fn(),
    },

    cabinDebug: {
      toggle: vi.fn(),
      isEnabled: vi.fn(() => false),
      update: vi.fn().mockImplementation(() => {
        callOrder.push('debug');
      }),
      dispose: vi.fn(),
    },
  };

  return deps;
}

// Helper type to reference the fake wheel state type
interface WheelStateData {
  readonly compression: number;
  readonly steerAngle: number;
  readonly contact: boolean;
  readonly load: number;
  readonly longitudinalForce: number;
  readonly lateralForce: number;
  readonly longitudinalSlip: number;
  readonly lateralSpeed: number;
  readonly forwardSpeed: number;
}

const FAKE_PHYS_RESULT: PhysicsStepResult = {
  stepsExecuted: 1,
  interpolationAlpha: 0.5,
  droppedTime: 0,
  accumulator: 0.001,
};

const FAKE_VISUAL_TRANSFORM: CameraBaseTransform = {
  position: { x: 0, y: 0, z: 0 },
  rotation: { x: 0, y: 0, z: 0, w: 1 },
};

function motionState(overrides: Partial<VehicleMotionState> = {}): VehicleMotionState {
  return { ...zeroVehicleMotionState(), ...overrides };
}

const FRAME_DT = 1 / 60;

/* ------------------------------------------------------------------ */
/* Tests                                                              */
/* ------------------------------------------------------------------ */

describe('VehiclePresentation — update order', () => {
  it('calls components in the correct order: poll, wheels, cabin+steering+instruments, camera, overlay', () => {
    const deps = createFakeDeps();
    const presentation = new VehiclePresentation(deps as unknown as VehiclePresentationDeps);

    presentation.update(FAKE_PHYS_RESULT, FRAME_DT, 0, 0);

    expect(deps.callOrder).toEqual([
      'poll',
      'wheels',
      'cabin',
      'steering',
      'instruments',
      'camera',
      'overlay',
    ]);
  });

  it('does not update the cabin debug renderer when it is disabled', () => {
    const deps = createFakeDeps();
    deps.cabinDebug.isEnabled.mockReturnValue(false);
    const presentation = new VehiclePresentation(deps as unknown as VehiclePresentationDeps);

    presentation.update(FAKE_PHYS_RESULT, FRAME_DT, 0, 0);

    expect(deps.cabinDebug.update).not.toHaveBeenCalled();
    expect(deps.callOrder).not.toContain('debug');
  });

  it('updates the cabin debug renderer when it is enabled', () => {
    const deps = createFakeDeps();
    deps.cabinDebug.isEnabled.mockReturnValue(true);
    const presentation = new VehiclePresentation(deps as unknown as VehiclePresentationDeps);

    presentation.update(FAKE_PHYS_RESULT, FRAME_DT, 0, 0);

    expect(deps.cabinDebug.update).toHaveBeenCalledTimes(1);
    expect(deps.callOrder).toContain('debug');
    // debug should be last
    expect(deps.callOrder[deps.callOrder.length - 1]).toBe('debug');
  });

  it('toggles cabin debug on toggleAnchorDebug pulse', () => {
    const deps = createFakeDeps();
    deps.cameraInputManager.poll.mockImplementation(() => {
      deps.callOrder.push('poll');
      const state = createCameraInputState();
      state.toggleAnchorDebug = true;
      return state;
    });
    const presentation = new VehiclePresentation(deps as unknown as VehiclePresentationDeps);

    presentation.update(FAKE_PHYS_RESULT, FRAME_DT, 0, 0);

    expect(deps.cabinDebug.toggle).toHaveBeenCalledTimes(1);
  });

  it('passes throttle from the update call to the engine speed source', () => {
    const deps = createFakeDeps();
    const presentation = new VehiclePresentation(deps as unknown as VehiclePresentationDeps);

    presentation.update(FAKE_PHYS_RESULT, FRAME_DT, 0, 0.75);

    expect(deps.engineSpeedSource.getEstimatedRpm).toHaveBeenCalledWith(expect.anything(), 0.75);
  });

  it('passes camera input, visual transform, motion state, dt, and elapsed to camera manager', () => {
    const deps = createFakeDeps();
    const presentation = new VehiclePresentation(deps as unknown as VehiclePresentationDeps);

    presentation.update(FAKE_PHYS_RESULT, FRAME_DT, 3.5, 0);

    expect(deps.cameraManager.update).toHaveBeenCalledTimes(1);
    const callArgs = deps.cameraManager.update.mock.calls[0]!;
    expect(callArgs[1]).toEqual(FAKE_VISUAL_TRANSFORM);
    expect(callArgs[3]).toBe(FRAME_DT);
    expect(callArgs[4]).toBe(3.5);
  });

  it('converts vehicle steeringAngle from radians to degrees for SteeringWheelVisual', () => {
    const deps = createFakeDeps();
    deps.vehicle.getMotionState = (): VehicleMotionState => motionState({ steeringAngle: 0.5 });
    const presentation = new VehiclePresentation(deps as unknown as VehiclePresentationDeps);

    presentation.update(FAKE_PHYS_RESULT, FRAME_DT, 0, 0);

    expect(deps.steeringWheel.update).toHaveBeenCalledTimes(1);
    const [angleDeg, dt] = deps.steeringWheel.update.mock.calls[0] as [number, number];
    expect(angleDeg).toBeCloseTo((0.5 * 180) / Math.PI, 5);
    expect(dt).toBe(FRAME_DT);
  });
});

describe('VehiclePresentation — cabin visibility', () => {
  it('shows cabin in driver mode', () => {
    const deps = createFakeDeps();
    deps.cameraManager.getMetrics.mockReturnValue({
      mode: 'driver',
      pointerLocked: false,
      reducedMotion: false,
      vibrationEnabled: true,
    });
    const presentation = new VehiclePresentation(deps as unknown as VehiclePresentationDeps);

    presentation.update(FAKE_PHYS_RESULT, FRAME_DT, 0, 0);

    expect(deps.cabinVisual.setDriverVisibility).toHaveBeenCalledWith(true);
  });

  it('hides cabin in chase mode', () => {
    const deps = createFakeDeps();
    deps.cameraManager.getMetrics.mockReturnValue({
      mode: 'chase',
      pointerLocked: false,
      reducedMotion: false,
      vibrationEnabled: true,
    });
    const presentation = new VehiclePresentation(deps as unknown as VehiclePresentationDeps);

    presentation.update(FAKE_PHYS_RESULT, FRAME_DT, 0, 0);

    expect(deps.cabinVisual.setDriverVisibility).toHaveBeenCalledWith(false);
  });

  it('hides cabin in debug mode', () => {
    const deps = createFakeDeps();
    deps.cameraManager.getMetrics.mockReturnValue({
      mode: 'debug',
      pointerLocked: false,
      reducedMotion: false,
      vibrationEnabled: true,
    });
    const presentation = new VehiclePresentation(deps as unknown as VehiclePresentationDeps);

    presentation.update(FAKE_PHYS_RESULT, FRAME_DT, 0, 0);

    expect(deps.cabinVisual.setDriverVisibility).toHaveBeenCalledWith(false);
  });
});

describe('VehiclePresentation — resetFilters', () => {
  it('delegates to cameraManager.resetFilters', () => {
    const deps = createFakeDeps();
    const presentation = new VehiclePresentation(deps as unknown as VehiclePresentationDeps);

    presentation.resetFilters();

    expect(deps.cameraManager.resetFilters).toHaveBeenCalledTimes(1);
  });
});

describe('VehiclePresentation — dispose', () => {
  it('disposes every owned component exactly once', () => {
    const deps = createFakeDeps();
    const presentation = new VehiclePresentation(deps as unknown as VehiclePresentationDeps);

    presentation.dispose();

    expect(deps.wheelVisuals.dispose).toHaveBeenCalledTimes(1);
    expect(deps.cabinVisual.dispose).toHaveBeenCalledTimes(1);
    expect(deps.steeringWheel.dispose).toHaveBeenCalledTimes(1);
    expect(deps.instrumentCluster.dispose).toHaveBeenCalledTimes(1);
    expect(deps.cameraInputManager.dispose).toHaveBeenCalledTimes(1);
    expect(deps.overlay.dispose).toHaveBeenCalledTimes(1);
    expect(deps.cameraManager.dispose).toHaveBeenCalledTimes(1);
    expect(deps.cabinDebug.dispose).toHaveBeenCalledTimes(1);
  });

  it('is idempotent — double dispose does not throw', () => {
    const deps = createFakeDeps();
    const presentation = new VehiclePresentation(deps as unknown as VehiclePresentationDeps);

    presentation.dispose();
    presentation.dispose();

    expect(deps.wheelVisuals.dispose).toHaveBeenCalledTimes(1);
    expect(deps.cameraManager.dispose).toHaveBeenCalledTimes(1);
  });
});

describe('VehiclePresentation — getCameraMetrics', () => {
  it('merges camera manager metrics with vehicle motion state', () => {
    const deps = createFakeDeps();
    deps.cameraManager.getMetrics.mockReturnValue({
      mode: 'driver',
      pointerLocked: true,
      reducedMotion: false,
      vibrationEnabled: true,
    });
    const presentation = new VehiclePresentation(deps as unknown as VehiclePresentationDeps);

    const metrics = presentation.getCameraMetrics();

    expect(metrics).toHaveProperty('cameraMode', 'driver');
    expect(metrics).toHaveProperty('pointerLocked', true);
  });
});

describe('VehiclePresentation — overlay nullability', () => {
  it('skips overlay update when overlay is null', () => {
    const deps = createFakeDeps();
    const nullOverlayDeps = { ...deps, overlay: null };
    const presentation = new VehiclePresentation(
      nullOverlayDeps as unknown as VehiclePresentationDeps,
    );

    // Should not throw
    expect(() => presentation.update(FAKE_PHYS_RESULT, FRAME_DT, 0, 0)).not.toThrow();
  });

  it('skips overlay dispose when overlay is null', () => {
    const deps = createFakeDeps();
    const nullOverlayDeps = { ...deps, overlay: null };
    const presentation = new VehiclePresentation(
      nullOverlayDeps as unknown as VehiclePresentationDeps,
    );

    expect(() => presentation.dispose()).not.toThrow();
  });
});

describe('VehiclePresentation — camera mode propagation', () => {
  it('does not call setMode on cameraInputManager (delegated to CameraManager)', () => {
    const deps = createFakeDeps();
    const presentation = new VehiclePresentation(deps as unknown as VehiclePresentationDeps);

    deps.cameraManager.getMetrics.mockReturnValue({
      mode: 'chase',
      pointerLocked: false,
      reducedMotion: false,
      vibrationEnabled: true,
    });

    presentation.update(FAKE_PHYS_RESULT, FRAME_DT, 0, 0);

    // VehiclePresentation does NOT propagate mode — CameraManager handles it internally
    expect(deps.cameraInputManager.setMode).not.toHaveBeenCalled();
  });
});
