import { describe, expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { DriverCameraController } from '@/camera/DriverCameraController';
import { createCameraInputState } from '@/camera/CameraInputState';
import { defaultCameraConfig, defaultCameraAccessibility } from '@/config/cameraConfig';
import { zeroVehicleMotionState } from '@/vehicle/VehicleMotionState';

/**
 * Regression test for the driver camera orientation convention.
 *
 * The composer, vehicle math, and Babylon cameras all agree that the camera's
 * world-space forward is +z in the default left-handed scene. This test pins
 * that contract: with an identity base transform, the driver camera must look
 * along +z (the vehicle's forward), NOT -z. A past bug applied a YAW_PI flip
 * assuming "Babylon cameras look along -z", which pointed the driver camera
 * backward into the cabin and produced a black view.
 */

const IDENTITY = { x: 0, y: 0, z: 0, w: 1 };

describe('DriverCameraController orientation', () => {
  it('looks along +z (vehicle forward) for an identity base transform', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const controller = new DriverCameraController(scene, defaultCameraConfig);
    const camera = controller.getCamera();

    const identityBase = { position: { x: 0, y: 0.8, z: 0 }, rotation: IDENTITY };

    controller.update(
      createCameraInputState(),
      identityBase,
      zeroVehicleMotionState(),
      1 / 60,
      1 / 60,
      defaultCameraAccessibility,
    );

    scene.render();
    const matrix = camera.getWorldMatrix().m;
    const forward = { x: matrix[8], y: matrix[9], z: matrix[10] };

    expect(forward.x).toBeCloseTo(0, 6);
    expect(forward.y).toBeCloseTo(0, 6);
    expect(forward.z).toBeCloseTo(1, 6);

    // The debug-panel telemetry forward vector must agree (+z), not -z.
    const metrics = controller.getMetrics();
    expect(metrics.cameraForwardX).toBeCloseTo(0, 6);
    expect(metrics.cameraForwardY).toBeCloseTo(0, 6);
    expect(metrics.cameraForwardZ).toBeCloseTo(1, 6);

    controller.dispose();
    scene.dispose();
    engine.dispose();
  });

  it('points forward along the base yaw (vehicle heading), not flipped 180deg', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const controller = new DriverCameraController(scene, defaultCameraConfig);
    const camera = controller.getCamera();

    // Vehicle rotated 90deg about Y. Babylon world matrix column 2 is the
    // camera's local +z axis. A 90deg yaw must rotate +z onto +x (not -x).
    const yawBase = {
      position: { x: 0, y: 0.8, z: 0 },
      rotation: { x: 0, y: Math.sin(Math.PI / 4), z: 0, w: Math.cos(Math.PI / 4) },
    };

    controller.update(
      createCameraInputState(),
      yawBase,
      zeroVehicleMotionState(),
      1 / 60,
      1 / 60,
      defaultCameraAccessibility,
    );

    scene.render();
    const matrix = camera.getWorldMatrix().m;
    const forward = { x: matrix[8], y: matrix[9], z: matrix[10] };

    expect(forward.x).toBeCloseTo(1, 5);
    expect(forward.y).toBeCloseTo(0, 5);
    expect(forward.z).toBeCloseTo(0, 5);

    controller.dispose();
    scene.dispose();
    engine.dispose();
  });
});
