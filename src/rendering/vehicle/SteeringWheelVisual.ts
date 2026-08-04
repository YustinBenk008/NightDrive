import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';

import type { Scene } from '@babylonjs/core/scene';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { IDisposable } from '@/rendering/lifecycle/DisposableStore';
import { moveTowardExp } from '@/camera/CameraMath';
import { computeSteeringWheelTarget } from '@/rendering/vehicle/SteeringWheelMath';

/** Configuration accepted by SteeringWheelVisual. */
export interface SteeringWheelConfig {
  readonly ratio: number;
  readonly maxAngleDeg: number;
  readonly smoothing: number;
}

/** All materials required by the steering wheel mesh. */
export interface SteeringWheelMaterials {
  readonly metal: StandardMaterial;
  readonly dashboard: StandardMaterial;
}

/**
 * Visual representation of the steering wheel.
 *
 * Creates a three-spoke wheel: torus rim + 3 cylinder spokes + central hub.
 * The wheel rotation is driven by the processed vehicle steering angle,
 * with frame-rate-independent return-to-centre damping when input is released.
 *
 * Reads ONLY from VehicleMotionState.steeringAngle (processed), never from
 * raw keyboard input.
 */
export class SteeringWheelVisual implements IDisposable {
  private readonly root: TransformNode;
  private readonly rim: Mesh;
  private readonly hub: Mesh;
  private readonly spokes: Mesh[] = [];
  private readonly config: SteeringWheelConfig;
  private currentAngleDeg = 0;

  constructor(
    scene: Scene,
    anchor: TransformNode,
    materials: SteeringWheelMaterials,
    config: SteeringWheelConfig,
  ) {
    this.config = config;
    this.root = new TransformNode('steeringWheel_root', scene);
    this.root.parent = anchor;

    // ── Torus rim ──
    this.rim = MeshBuilder.CreateTorus(
      'steeringWheel_rim',
      { diameter: 0.32, thickness: 0.018, tessellation: 32 },
      scene,
    );
    this.rim.parent = this.root;
    this.rim.material = materials.metal;

    // ── Central hub ──
    this.hub = MeshBuilder.CreateCylinder(
      'steeringWheel_hub',
      { diameter: 0.06, height: 0.02, tessellation: 16 },
      scene,
    );
    this.hub.parent = this.root;
    this.hub.material = materials.dashboard;

    // ── Three spokes (0°, 120°, 240° around the rim) ──
    const spokeAngles = [0, (2 * Math.PI) / 3, (4 * Math.PI) / 3];
    for (let i = 0; i < spokeAngles.length; i++) {
      const angle = spokeAngles[i]!;
      const spoke = MeshBuilder.CreateCylinder(
        `steeringWheel_spoke_${i}`,
        { diameter: 0.012, height: 0.13, tessellation: 8 },
        scene,
      );
      spoke.parent = this.root;

      // Position spoke from hub centre outward at the given angle.
      const radius = 0.13;
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius;
      spoke.position.set(x, y, 0);

      // Rotate spoke to lie radially (perpendicular to the hub axis).
      // The cylinder is Y-aligned by default; rotate it around Z to point outward.
      spoke.rotation.z = angle - Math.PI / 2;

      spoke.material = materials.metal;
      this.spokes.push(spoke);
    }

    // Initial rotation: no steering input → 0° rotation around local Z axis.
    this.root.rotation.z = 0;
  }

  /**
   * Drives the steering wheel rotation from the processed vehicle steering angle.
   *
   * @param steeringAngle - Processed steering angle from VehicleMotionState (degrees).
   * @param dt            - Delta time in seconds (frame-rate-independent damping).
   */
  update(steeringAngle: number, dt: number): void {
    const targetDeg = computeSteeringWheelTarget(
      steeringAngle,
      this.config.ratio,
      this.config.maxAngleDeg,
    );

    // Frame-rate-independent exponential smoothing toward target.
    this.currentAngleDeg = moveTowardExp(
      this.currentAngleDeg,
      targetDeg,
      this.config.smoothing,
      dt,
    );

    // Apply rotation around Z axis (spokes lie in XY plane).
    this.root.rotation.z = (this.currentAngleDeg * Math.PI) / 180;
  }

  dispose(): void {
    this.rim.dispose();
    this.hub.dispose();
    for (const spoke of this.spokes) {
      spoke.dispose();
    }
    this.spokes.length = 0;
    this.root.dispose();
  }
}
