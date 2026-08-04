export interface ChassisStateData {
  readonly position: { x: number; y: number; z: number };
  readonly rotation: { x: number; y: number; z: number; w: number };
  readonly linearVelocity: { x: number; y: number; z: number };
  readonly angularVelocity: { x: number; y: number; z: number };
  readonly grounded: boolean;
  readonly upsideDown: boolean;
  readonly sleeping: boolean;
}

export function zeroChassisState(): ChassisStateData {
  return {
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    linearVelocity: { x: 0, y: 0, z: 0 },
    angularVelocity: { x: 0, y: 0, z: 0 },
    grounded: false,
    upsideDown: false,
    sleeping: false,
  };
}

export function isUpsideDown(
  rotation: { x: number; y: number; z: number; w: number },
  threshold = 0,
): boolean {
  const qx = rotation.x;
  const qz = rotation.z;
  const upY = 1 - 2 * (qx * qx + qz * qz);
  return upY < threshold;
}
