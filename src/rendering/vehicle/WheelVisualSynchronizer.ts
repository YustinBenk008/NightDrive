import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Quaternion } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { IDisposable } from '@/rendering/lifecycle/DisposableStore';
import type { VehicleConfig } from '@/config/vehicleConfig';
import type { WheelStateData } from '@/vehicle/WheelState';
import type { Quat, Vec3 } from '@/vehicle/VehicleMath';
import { transformLocalToWorld } from '@/vehicle/VehicleMath';

/** Interpolated vehicle-root transform used to place wheel visuals. */
export interface VehicleVisualTransform {
  readonly position: Vec3;
  readonly rotation: Quat;
}

const AXIS_Y = new Vector3(0, 1, 0);
/** Rotates a Y-aligned cylinder so its axis lies along the wheel's lateral (X) axis. */
const TILT = new Quaternion(0, 0, -Math.SQRT1_2, Math.SQRT1_2);

const _base = new Quaternion();
const _yaw = new Quaternion();
const _q = new Quaternion();

/**
 * Creates one cylinder mesh per configured wheel and snaps them to the
 * latest wheel telemetry each frame. Provisional placeholder visuals —
 * no tyre spin, no anti-aliased rims.
 */
export class WheelVisualSynchronizer implements IDisposable {
  private readonly meshes: Mesh[] = [];
  private readonly config: VehicleConfig;
  private readonly source: () => VehicleVisualTransform;

  constructor(scene: Scene, config: VehicleConfig, source: () => VehicleVisualTransform) {
    this.config = config;
    this.source = source;

    const mat = new StandardMaterial('wheelMat', scene);
    mat.diffuseColor = new Color3(0.05, 0.05, 0.06);
    mat.specularColor = Color3.Black();

    for (const wheel of config.wheels) {
      const mesh = MeshBuilder.CreateCylinder(
        `wheel_${wheel.id}`,
        {
          diameter: wheel.radius * 2,
          height: wheel.width,
          tessellation: 12,
        },
        scene,
      );
      mesh.material = mat;
      mesh.rotationQuaternion = new Quaternion();
      this.meshes.push(mesh);
    }
  }

  update(states: readonly WheelStateData[]): void {
    const visualTransform = this.source();
    _base.set(
      visualTransform.rotation.x,
      visualTransform.rotation.y,
      visualTransform.rotation.z,
      visualTransform.rotation.w,
    );

    for (let i = 0; i < this.meshes.length && i < states.length; i++) {
      const wheel = this.config.wheels[i]!;
      const st = states[i]!;
      const mesh = this.meshes[i]!;

      // Wheel centre sits `restLength - compression·travel` below the anchor.
      const anchorY =
        wheel.anchor.y - (wheel.suspensionRestLength - st.compression * wheel.suspensionTravel);
      const world = transformLocalToWorld(
        { x: wheel.anchor.x, y: anchorY, z: wheel.anchor.z },
        visualTransform.rotation,
      );

      mesh.position.set(
        visualTransform.position.x + world.x,
        visualTransform.position.y + world.y,
        visualTransform.position.z + world.z,
      );

      // Steer yaw in the body frame, then tilt the cylinder onto the axis.
      Quaternion.RotationAxisToRef(AXIS_Y, st.steerAngle, _yaw);
      _q.copyFrom(_base);
      _q.multiplyInPlace(_yaw);
      _q.multiplyInPlace(TILT);
      mesh.rotationQuaternion!.copyFrom(_q);
    }
  }

  /** Toggles visibility of all wheel meshes (for driver-mode hiding). */
  setVisible(visible: boolean): void {
    for (const mesh of this.meshes) {
      mesh.setEnabled(visible);
    }
  }

  dispose(): void {
    for (const mesh of this.meshes) {
      mesh.dispose();
    }
    this.meshes.length = 0;
  }
}
