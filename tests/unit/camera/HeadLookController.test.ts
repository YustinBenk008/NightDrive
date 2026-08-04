import { beforeEach, describe, expect, it } from 'vitest';
import { HeadLookController } from '@/camera/HeadLookController';
import { defaultCameraConfig } from '@/config/cameraConfig';

const DEG_TO_RAD = Math.PI / 180;

describe('HeadLookController', () => {
  let controller: HeadLookController;

  beforeEach(() => {
    controller = new HeadLookController(defaultCameraConfig);
  });

  describe('limits and smoothing', () => {
    it('clamps huge look deltas to the configured yaw and pitch limits', () => {
      controller.addLookDelta(1_000_000, -1_000_000);
      controller.update(1);
      expect(controller.state.targetYaw).toBe(defaultCameraConfig.yawLimitRightDeg * DEG_TO_RAD);
      expect(controller.state.targetPitch).toBe(defaultCameraConfig.pitchLimitUpDeg * DEG_TO_RAD);
    });

    it('clamps to the symmetric left yaw and down pitch limits', () => {
      controller.addLookDelta(-1_000_000, 1_000_000);
      controller.update(1 / 60);
      expect(controller.state.targetYaw).toBe(-defaultCameraConfig.yawLimitLeftDeg * DEG_TO_RAD);
      expect(controller.state.targetPitch).toBe(
        -defaultCameraConfig.pitchLimitDownDeg * DEG_TO_RAD,
      );
    });

    it('applies mouse X to yaw and mouse Y to pitch with configurable sensitivity', () => {
      controller.addLookDelta(100, -100);
      controller.update(1 / 60);
      expect(controller.state.targetYaw).toBeCloseTo(100 * defaultCameraConfig.lookSensitivity, 12);
      expect(controller.state.targetPitch).toBeCloseTo(
        100 * defaultCameraConfig.lookSensitivity,
        12,
      );
    });

    it('looks down when the pointer moves down and up when it moves up', () => {
      controller.addLookDelta(0, 100);
      controller.update(1 / 60);
      expect(controller.state.targetPitch).toBeCloseTo(
        -100 * defaultCameraConfig.lookSensitivity,
        12,
      );
      controller.reset();
      controller.addLookDelta(0, -100);
      controller.update(1 / 60);
      expect(controller.state.targetPitch).toBeCloseTo(
        100 * defaultCameraConfig.lookSensitivity,
        12,
      );
    });

    it('accumulates deltas across frames before clamping', () => {
      for (let frame = 0; frame < 5; frame += 1) controller.addLookDelta(100, 0);
      controller.update(1 / 60);
      expect(controller.state.targetYaw).toBeCloseTo(
        5 * 100 * defaultCameraConfig.lookSensitivity,
        12,
      );
    });

    it('sanitizes non-finite look deltas and leaves targets unchanged', () => {
      controller.addLookDelta(Number.NaN, Number.POSITIVE_INFINITY);
      controller.update(1 / 60);
      expect(controller.state.targetYaw).toBe(0);
      expect(controller.state.targetPitch).toBe(0);
      controller.addLookDelta(50, Number.NaN);
      controller.update(1 / 60);
      expect(controller.state.targetYaw).toBeCloseTo(50 * defaultCameraConfig.lookSensitivity, 12);
      expect(controller.state.targetPitch).toBe(0);
    });

    it('never snaps the current view instantly to its target', () => {
      controller.addLookDelta(100, 0);
      controller.update(1 / 60);
      const targetYaw = 100 * defaultCameraConfig.lookSensitivity;
      expect(controller.state.currentYaw).toBeGreaterThan(0);
      expect(controller.state.currentYaw).toBeLessThan(targetYaw);
    });

    it('damps current yaw and pitch independently toward their targets', () => {
      controller.addLookDelta(100, -60);
      controller.update(1 / 60);
      const state = controller.state;
      expect(state.currentYaw).toBeGreaterThan(0);
      expect(state.currentYaw).toBeLessThan(state.targetYaw);
      expect(state.currentPitch).toBeGreaterThan(0);
      expect(state.currentPitch).toBeLessThan(state.targetPitch);
    });

    it('produces equal smoothing at 30 and 60 fps', () => {
      const at30 = new HeadLookController(defaultCameraConfig);
      at30.addLookDelta(100, 0);
      at30.update(1 / 30);
      for (let frame = 0; frame < 29; frame += 1) at30.update(1 / 30);

      const at60 = new HeadLookController(defaultCameraConfig);
      at60.addLookDelta(100, 0);
      at60.update(1 / 60);
      for (let frame = 0; frame < 59; frame += 1) at60.update(1 / 60);

      expect(at30.state.currentYaw).toBeCloseTo(at60.state.currentYaw, 12);
    });

    it('sanitizes non-finite frame deltas', () => {
      controller.addLookDelta(100, 0);
      controller.update(Number.NaN);
      expect(controller.state.targetYaw).toBeCloseTo(100 * defaultCameraConfig.lookSensitivity, 12);
      expect(Number.isFinite(controller.state.currentYaw)).toBe(true);
    });
  });

  describe('manual recentering', () => {
    it('zeroes targets on request and recenters at the manual speed until convergence', () => {
      controller.addLookDelta(400, 200);
      controller.update(1 / 60);
      expect(controller.state.targetYaw).toBeCloseTo(400 * defaultCameraConfig.lookSensitivity, 12);

      controller.requestRecenter();
      expect(controller.state.targetYaw).toBe(0);
      expect(controller.state.targetPitch).toBe(0);

      controller.update(1 / 60);
      expect(controller.state.recentring).toBe(true);

      for (let frame = 0; frame < 600; frame += 1) controller.update(1 / 60);
      expect(controller.state.currentYaw).toBeCloseTo(0, 10);
      expect(controller.state.currentPitch).toBeCloseTo(0, 10);
      expect(controller.state.recentring).toBe(false);
    });

    it('zeroes targets on request and recenters from a negative yaw until convergence', () => {
      controller.addLookDelta(-400, 0);
      controller.update(1 / 60);
      expect(controller.state.targetYaw).toBeCloseTo(
        -400 * defaultCameraConfig.lookSensitivity,
        12,
      );

      controller.requestRecenter();
      expect(controller.state.targetYaw).toBe(0);
      expect(controller.state.targetPitch).toBe(0);

      controller.update(1 / 60);
      expect(controller.state.recentring).toBe(true);

      for (let frame = 0; frame < 600; frame += 1) controller.update(1 / 60);
      expect(controller.state.currentYaw).toBeCloseTo(0, 10);
      expect(controller.state.recentring).toBe(false);
    });

    it('uses the manual recenter speed rather than look smoothing while recentring', () => {
      controller.addLookDelta(100, 0);
      controller.update(1 / 60);
      const before = controller.state.currentYaw;

      controller.requestRecenter();
      controller.update(1 / 60);
      const expected = before * Math.exp(-defaultCameraConfig.manualRecenterSpeed / 60);
      expect(controller.state.currentYaw).toBeCloseTo(expected, 10);
      expect(controller.state.recentring).toBe(true);
    });

    it('drops look deltas queued in the same frame as a manual recenter', () => {
      controller.addLookDelta(100, 50);
      controller.requestRecenter();
      controller.update(1 / 60);
      expect(controller.state.targetYaw).toBe(0);
      expect(controller.state.targetPitch).toBe(0);
    });
  });

  describe('automatic recentering', () => {
    it('drifts targets toward zero only after the configured idle delay', () => {
      controller.addLookDelta(100, 0);
      controller.update(1 / 60);
      const target = controller.state.targetYaw;

      for (let frame = 0; frame < 60; frame += 1) controller.update(1 / 60);
      expect(controller.state.targetYaw).toBeCloseTo(target, 12);
      expect(controller.state.recentring).toBe(false);

      for (let frame = 0; frame < 30; frame += 1) controller.update(1 / 60);
      expect(controller.state.targetYaw).toBeLessThan(target);
      expect(controller.state.targetYaw).toBeGreaterThan(0);
      expect(controller.state.recentring).toBe(true);
    });

    it('drifts the pitch target toward zero after the idle delay', () => {
      controller.addLookDelta(0, -100);
      controller.update(1 / 60);
      const target = controller.state.targetPitch;
      for (let frame = 0; frame < 90; frame += 1) controller.update(1 / 60);
      expect(controller.state.targetPitch).toBeLessThan(target);
      expect(controller.state.targetPitch).toBeGreaterThan(0);
    });

    it('resets the idle timer and suppresses auto-recenter while actively looking', () => {
      controller.addLookDelta(100, 0);
      controller.update(1 / 60);
      const target = controller.state.targetYaw;

      for (let frame = 0; frame < 54; frame += 1) controller.update(1 / 60);
      controller.addLookDelta(1, 0);
      controller.update(1 / 60);
      expect(controller.state.activelyLooking).toBe(true);

      for (let frame = 0; frame < 54; frame += 1) controller.update(1 / 60);
      expect(controller.state.targetYaw).toBeCloseTo(
        target + defaultCameraConfig.lookSensitivity,
        12,
      );
    });
  });

  describe('state management', () => {
    it('reports activelyLooking only on frames that consumed look input', () => {
      controller.addLookDelta(100, 0);
      controller.update(1 / 60);
      expect(controller.state.activelyLooking).toBe(true);
      controller.update(1 / 60);
      expect(controller.state.activelyLooking).toBe(false);
    });

    it('clearDeltas drops accumulated look input', () => {
      controller.addLookDelta(100, 50);
      controller.clearDeltas();
      controller.update(1 / 60);
      expect(controller.state.targetYaw).toBe(0);
      expect(controller.state.targetPitch).toBe(0);
    });

    it('reset zeroes angles and clears recenter and look state', () => {
      controller.addLookDelta(1_000_000, -1_000_000);
      controller.update(1 / 60);
      controller.requestRecenter();
      controller.reset();
      expect(controller.state.currentYaw).toBe(0);
      expect(controller.state.currentPitch).toBe(0);
      expect(controller.state.targetYaw).toBe(0);
      expect(controller.state.targetPitch).toBe(0);
      expect(controller.state.recentring).toBe(false);
      expect(controller.state.activelyLooking).toBe(false);
      controller.update(1 / 60);
      expect(controller.state.targetYaw).toBe(0);
    });
  });
});
