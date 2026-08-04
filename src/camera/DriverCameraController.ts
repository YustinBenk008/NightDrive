import { UniversalCamera } from '@babylonjs/core/Cameras/universalCamera';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import { composeQuaternionData, dampingAlpha } from '@/camera/CameraMath';
import type { QuaternionData } from '@/camera/CameraMath';
import type { CameraInputState } from '@/camera/CameraInputState';
import type { CameraMode } from '@/camera/CameraMode';
import { HeadLookController } from '@/camera/HeadLookController';
import { CameraMotionController } from '@/camera/CameraMotionController';
import { CameraShakeController } from '@/camera/CameraShakeController';
import {
  composeDriverCameraTransform,
  createCameraTransform,
} from '@/camera/CameraTransformComposer';
import type { CameraBaseTransform, CameraTransform } from '@/camera/CameraTransformComposer';
import type {
  CameraAccessibilityConfig,
  CameraVector3,
  DriverCameraConfig,
} from '@/config/cameraConfig';
import { defaultCameraAccessibility } from '@/config/cameraConfig';
import type { IDisposable } from '@/rendering/lifecycle/DisposableStore';
import type { VehicleMotionState } from '@/vehicle/VehicleMotionState';

/**
 * Read-only telemetry snapshot of the driver camera. `mode` is always `'driver'`
 * because this controller only ever renders the driver view; `CameraManager`
 * reports the live application mode on top of these channels.
 */
export interface DriverCameraMetrics {
  readonly mode: CameraMode;
  readonly currentYaw: number;
  readonly targetYaw: number;
  readonly currentPitch: number;
  readonly targetPitch: number;
  readonly seatPosition: CameraVector3;
  readonly seatRotation: Readonly<{ x: number; y: number; z: number; w: number }>;
  readonly accelerationPitch: number;
  readonly brakingPitch: number;
  readonly curveRoll: number;
  readonly shakeMagnitude: number;
  readonly fov: number;
  readonly reducedMotion: boolean;
  readonly vibrationEnabled: boolean;
  readonly motionIntensity: number;
  readonly dynamicFovEnabled: boolean;
  readonly smoothingBase: number;
  readonly smoothingMotion: number;
  readonly smoothingLook: number;
  readonly smoothingShake: number;
  readonly nearClip: number;
  readonly farClip: number;
  /** World-space camera forward axis (unit vector, +z = vehicle forward). */
  readonly cameraForwardX: number;
  readonly cameraForwardY: number;
  readonly cameraForwardZ: number;
}

/** Identity quaternion — the composer's +z forward already matches Babylon's
 * camera forward (+z in the default left-handed scene), so no conversion is
 * applied to the composed orientation. */
const IDENTITY: QuaternionData = { x: 0, y: 0, z: 0, w: 1 };

/* Tuning fallback mirrors src/config/cameraConfig.ts so a malformed config
 * degrades to finite, sensible behavior. */
const DEFAULT_BASE_SMOOTHING: number = 14;

/**
 * First-person driver camera. Owns the single shared game `UniversalCamera`
 * used by both driver and chase modes, with all Babylon inputs cleared — the
 * camera is positioned and oriented entirely by code each frame.
 *
 * Pipeline per frame: smooth the visual-root base transform at
 * `config.smoothing.base`, feed head-look deltas/recenter into
 * `HeadLookController`, advance secondary motion and shake, compose everything
 * through `composeDriverCameraTransform`, then write the transform to the
 * Babylon camera. The composer uses +z forward, which matches Babylon's camera
 * forward in the default left-handed scene, so the orientation is written
 * unchanged.
 */
export class DriverCameraController implements IDisposable {
  private readonly camera: UniversalCamera;
  private readonly config: DriverCameraConfig;
  private readonly baseResponse: number;
  private readonly headLook: HeadLookController;
  private readonly motion: CameraMotionController;
  private readonly shake: CameraShakeController;
  private readonly transform: CameraTransform = createCameraTransform();
  private readonly cameraRotation: QuaternionData = { x: 0, y: 0, z: 0, w: 1 };

  private readonly smoothedBase = {
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
  };
  private baseInitialized = false;
  private lastAccessibility: CameraAccessibilityConfig = { ...defaultCameraAccessibility };

  constructor(scene: Scene, config: DriverCameraConfig) {
    this.config = config;
    this.baseResponse =
      Number.isFinite(config.smoothing.base) && config.smoothing.base > 0
        ? config.smoothing.base
        : DEFAULT_BASE_SMOOTHING;

    this.camera = new UniversalCamera('gameCam', new Vector3(0, 0.8, 0), scene);
    // No Babylon inputs: driver and chase are fully code-driven. Controls are
    // attached only to the debug camera while debug mode is active.
    this.camera.inputs.clear();
    this.camera.fov = config.fov;
    this.camera.minZ = config.minZ;
    this.camera.maxZ = config.maxZ;
    this.camera.rotationQuaternion = new Quaternion();

    this.headLook = new HeadLookController(config);
    this.motion = new CameraMotionController(config);
    this.shake = new CameraShakeController(config);
  }

  getCamera(): UniversalCamera {
    return this.camera;
  }

  /**
   * Advances the driver camera by `dt` seconds at absolute `elapsed` time.
   * `visualTransform` is the interpolated vehicle root (chassis); `motionState`
   * drives secondary motion and shake; `accessibility` gates reduced-motion,
   * vibration, intensity, and dynamic FOV.
   */
  update(
    input: CameraInputState,
    visualTransform: CameraBaseTransform,
    motionState: VehicleMotionState,
    dt: number,
    elapsed: number,
    accessibility: CameraAccessibilityConfig,
  ): void {
    this.lastAccessibility = accessibility;
    this.smoothBase(visualTransform, dt);

    if (input.recenter) {
      this.headLook.requestRecenter();
    }
    this.headLook.addLookDelta(input.lookDeltaX, input.lookDeltaY);
    const look = this.headLook.update(dt);
    const motion = this.motion.update(motionState, accessibility, dt);
    const shake = this.shake.update(motionState, accessibility, elapsed, dt);

    composeDriverCameraTransform(
      this.smoothedBase,
      this.config.seat,
      look,
      motion,
      shake,
      this.transform,
    );

    // Write the composed world transform to the Babylon camera. The composer
    // and all camera channels use +z forward, which matches Babylon's camera
    // forward (+z in the default left-handed scene), so the orientation is
    // written unchanged.
    const transform = this.transform;
    this.camera.position.set(transform.position.x, transform.position.y, transform.position.z);
    composeQuaternionData(transform.rotation, IDENTITY, this.cameraRotation);
    this.camera.rotationQuaternion?.set(
      this.cameraRotation.x,
      this.cameraRotation.y,
      this.cameraRotation.z,
      this.cameraRotation.w,
    );
    this.camera.fov = motion.fov;
  }

  /**
   * Resets every camera-base filter (base smoothing snap, head look, secondary
   * motion, shake) so the next update starts from a clean, centered state
   * without changing the camera mode.
   */
  resetFilters(): void {
    // Snap the base to the visual root on the next update, avoiding a lagged
    // position/rotation jump after a mode transition or a scene reset.
    this.baseInitialized = false;
    this.headLook.reset();
    this.motion.reset();
    this.shake.reset();
  }

  /** Plain telemetry snapshot for Task 9's debug metrics. */
  getMetrics(): DriverCameraMetrics {
    const look = this.headLook.state;
    const motion = this.motion.state;
    const r = this.transform.rotation;
    // Rotate the composer's +z forward axis by the final camera rotation to get
    // the world-space forward. This is the definitive +z forward check surfaced
    // in the debug panel and covered by the orientation regression tests.
    const cameraForwardX = 2 * (r.x * r.z + r.y * r.w);
    const cameraForwardY = 2 * (r.y * r.z - r.x * r.w);
    const cameraForwardZ = 1 - 2 * (r.x * r.x + r.y * r.y);
    return {
      mode: 'driver',
      currentYaw: look.currentYaw,
      targetYaw: look.targetYaw,
      currentPitch: look.currentPitch,
      targetPitch: look.targetPitch,
      seatPosition: this.config.seat.position,
      seatRotation: this.config.seat.rotation,
      accelerationPitch: motion.accelerationPitch,
      brakingPitch: motion.brakingPitch,
      curveRoll: motion.roll,
      shakeMagnitude: this.shake.state.magnitude,
      fov: motion.fov,
      reducedMotion: this.lastAccessibility.reducedMotion,
      vibrationEnabled: this.lastAccessibility.vibrationEnabled,
      motionIntensity: this.lastAccessibility.motionIntensity,
      dynamicFovEnabled: this.lastAccessibility.dynamicFovEnabled,
      smoothingBase: this.config.smoothing.base,
      smoothingMotion: this.config.smoothing.motion,
      smoothingLook: this.config.smoothing.look,
      smoothingShake: this.config.smoothing.shake,
      nearClip: this.config.minZ,
      farClip: this.config.maxZ,
      cameraForwardX,
      cameraForwardY,
      cameraForwardZ,
    };
  }

  /** Disposes the shared game camera (owned by this controller). */
  dispose(): void {
    this.camera.dispose();
  }

  private smoothBase(visualTransform: CameraBaseTransform, dt: number): void {
    const alpha = dampingAlpha(this.baseResponse, dt);
    const position = this.smoothedBase.position;
    const rotation = this.smoothedBase.rotation;

    if (!this.baseInitialized) {
      position.x = visualTransform.position.x;
      position.y = visualTransform.position.y;
      position.z = visualTransform.position.z;
      rotation.x = visualTransform.rotation.x;
      rotation.y = visualTransform.rotation.y;
      rotation.z = visualTransform.rotation.z;
      rotation.w = visualTransform.rotation.w;
      this.baseInitialized = true;
      return;
    }

    position.x += (visualTransform.position.x - position.x) * alpha;
    position.y += (visualTransform.position.y - position.y) * alpha;
    position.z += (visualTransform.position.z - position.z) * alpha;

    // Normalized-lerp (nlerp) of the orientation quaternion. At these per-frame
    // angles nlerp is visually indistinguishable from slerp and avoids an extra
    // rotation helper. The dot-product sign flip keeps interpolation on the
    // short arc.
    const bx = visualTransform.rotation.x;
    const by = visualTransform.rotation.y;
    const bz = visualTransform.rotation.z;
    const bw = visualTransform.rotation.w;
    const dot = rotation.x * bx + rotation.y * by + rotation.z * bz + rotation.w * bw;
    const sign = dot < 0 ? -1 : 1;
    const ix = rotation.x + (bx * sign - rotation.x) * alpha;
    const iy = rotation.y + (by * sign - rotation.y) * alpha;
    const iz = rotation.z + (bz * sign - rotation.z) * alpha;
    const iw = rotation.w + (bw * sign - rotation.w) * alpha;
    const length = Math.hypot(ix, iy, iz, iw);
    if (length > 1e-8) {
      rotation.x = ix / length;
      rotation.y = iy / length;
      rotation.z = iz / length;
      rotation.w = iw / length;
    }
  }
}
