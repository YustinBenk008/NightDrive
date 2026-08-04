import type { DriverCameraMetrics } from '@/camera/DriverCameraController';

/** Converts radians to a human-readable degree string (1 decimal). */
function deg(rad: number): string {
  return `${((rad * 180) / Math.PI).toFixed(1)}°`;
}

/** Formats a number with fixed decimals, dropping trailing zeros. */
function fmt(n: number, decimals = 2): string {
  return n.toFixed(decimals);
}

/**
 * Pure formatting function: maps a {@link DriverCameraMetrics} snapshot to
 * human-readable key-value strings for the debug panel.  No DOM or WebGL.
 */
export function buildCameraDebugMetrics(
  metrics: DriverCameraMetrics,
  managerMetrics?: { pointerLocked?: boolean },
): Record<string, string> {
  return {
    cameraMode: metrics.mode,
    pointerLock: managerMetrics?.pointerLocked === true ? 'locked' : 'unlocked',
    currentYaw: deg(metrics.currentYaw),
    targetYaw: deg(metrics.targetYaw),
    currentPitch: deg(metrics.currentPitch),
    targetPitch: deg(metrics.targetPitch),
    seatPos: `(${fmt(metrics.seatPosition.x)}, ${fmt(metrics.seatPosition.y)}, ${fmt(metrics.seatPosition.z)})`,
    accelPitch: deg(metrics.accelerationPitch),
    brakePitch: deg(metrics.brakingPitch),
    curveRoll: deg(metrics.curveRoll),
    shakeMag: fmt(metrics.shakeMagnitude, 3),
    fov: deg(metrics.fov),
    reducedMotion: metrics.reducedMotion ? 'yes' : 'no',
    vibration: metrics.vibrationEnabled ? 'on' : 'off',
    motionIntensity: fmt(metrics.motionIntensity),
    dynamicFov: metrics.dynamicFovEnabled ? 'on' : 'off',
    smoothBase: fmt(metrics.smoothingBase, 0),
    smoothMotion: fmt(metrics.smoothingMotion, 0),
    smoothLook: fmt(metrics.smoothingLook, 0),
    smoothShake: fmt(metrics.smoothingShake, 0),
    nearClip: fmt(metrics.nearClip),
    farClip: fmt(metrics.farClip, 0),
    fwd: `(${fmt(metrics.cameraForwardX)}, ${fmt(metrics.cameraForwardY)}, ${fmt(metrics.cameraForwardZ)})`,
  };
}
