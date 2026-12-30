import type { UniversalCamera } from '@babylonjs/core/Cameras/universalCamera';
import { Quaternion } from '@babylonjs/core/Maths/math.vector';
import { dampingAlpha } from '@/camera/CameraMath';
import type { CameraBaseTransform } from '@/camera/CameraTransformComposer';
import type { DriverCameraConfig } from '@/config/cameraConfig';
import type { IDisposable } from '@/rendering/lifecycle/DisposableStore';
import { transformLocalToWorld } from '@/vehicle/VehicleMath';

const _target = new Quaternion();

/**
 * External inspection camera that preserves the existing chase view. Uses the
 * same shared `UniversalCamera` owned by `DriverCameraController` (not
 * disposed here) and applies a configurable local offset with frame-rate-
 * independent smoothing. No head-look, motion, or shake channels.
 */
export class ChaseCameraController implements IDisposable {
  private readonly camera: UniversalCamera;
  private readonly offsetX: number;
  private readonly offsetY: number;
  private readonly offsetZ: number;
  private readonly response: number;
  private readonly smoothed = {
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
  };
  private initialized = false;

  constructor(camera: UniversalCamera, config: DriverCameraConfig) {
    this.camera = camera;
    this.offsetX = config.chase.offset.x;
    this.offsetY = config.chase.offset.y;
    this.offsetZ = config.chase.offset.z;
    this.response =
      Number.isFinite(config.chase.smoothing) && config.chase.smoothing > 0
        ? config.chase.smoothing
        : 7;
  }

  getCamera(): UniversalCamera {
    return this.camera;
  }

  update(visualTransform: CameraBaseTransform, dt: number): void {
    const alpha = dampingAlpha(this.response, dt);

    if (!this.initialized) {
      this.smoothed.position.x = visualTransform.position.x;
      this.smoothed.position.y = visualTransform.position.y;
      this.smoothed.position.z = visualTransform.position.z;
      this.smoothed.rotation.x = visualTransform.rotation.x;
      this.smoothed.rotation.y = visualTransform.rotation.y;
      this.smoothed.rotation.z = visualTransform.rotation.z;
      this.smoothed.rotation.w = visualTransform.rotation.w;
      this.initialized = true;
    }

    const s = this.smoothed;
    s.position.x += (visualTransform.position.x - s.position.x) * alpha;
    s.position.y += (visualTransform.position.y - s.position.y) * alpha;
    s.position.z += (visualTransform.position.z - s.position.z) * alpha;

    const bx = visualTransform.rotation.x;
    const by = visualTransform.rotation.y;
    const bz = visualTransform.rotation.z;
    const bw = visualTransform.rotation.w;
    const dot = s.rotation.x * bx + s.rotation.y * by + s.rotation.z * bz + s.rotation.w * bw;
    const sign = dot < 0 ? -1 : 1;
    const ix = s.rotation.x + (bx * sign - s.rotation.x) * alpha;
    const iy = s.rotation.y + (by * sign - s.rotation.y) * alpha;
    const iz = s.rotation.z + (bz * sign - s.rotation.z) * alpha;
    const iw = s.rotation.w + (bw * sign - s.rotation.w) * alpha;
    const len = Math.hypot(ix, iy, iz, iw);
    if (len > 1e-8) {
      s.rotation.x = ix / len;
      s.rotation.y = iy / len;
      s.rotation.z = iz / len;
      s.rotation.w = iw / len;
    }

    const worldOffset = transformLocalToWorld(
      { x: this.offsetX, y: this.offsetY, z: this.offsetZ },
      s.rotation,
    );
    this.camera.position.set(
      s.position.x + worldOffset.x,
      s.position.y + worldOffset.y,
      s.position.z + worldOffset.z,
    );

    _target.set(s.rotation.x, s.rotation.y, s.rotation.z, s.rotation.w);
    this.camera.rotationQuaternion?.copyFrom(_target);
  }

  resetFilters(): void {
    this.initialized = false;
  }

  dispose(): void {
    // The shared camera is owned by DriverCameraController — do not dispose it.
  }
}
