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
  readonly trim?: StandardMaterial;
  readonly handSkin?: StandardMaterial;
  readonly sleeve?: StandardMaterial;
}

/**
 * Late-1980s steering wheel oriented cleanly in the XY plane facing the driver,
 * with an open top arch framing the speedometer & tachometer dials and stylized
 * driver hands gripping the 9-and-3 positions.
 */
export class SteeringWheelVisual implements IDisposable {
  private readonly columnTilt: TransformNode;
  private readonly root: TransformNode;
  private readonly rim: Mesh;
  private readonly hub: Mesh;
  private readonly spokes: Mesh[] = [];
  private readonly extras: Mesh[] = [];
  private readonly config: SteeringWheelConfig;
  private currentAngleDeg = 0;

  constructor(
    scene: Scene,
    anchor: TransformNode,
    materials: SteeringWheelMaterials,
    config: SteeringWheelConfig,
  ) {
    this.config = config;

    // Slight backward steering-column tilt toward the driver's chest
    this.columnTilt = new TransformNode('steeringWheel_tilt', scene);
    this.columnTilt.parent = anchor;
    this.columnTilt.rotation.x = 0.22;

    this.root = new TransformNode('steeringWheel_root', scene);
    this.root.parent = this.columnTilt;

    const rimMat = materials.trim ?? materials.metal;
    const handMat = materials.handSkin ?? materials.dashboard;
    const sleeveMat = materials.sleeve ?? materials.dashboard;

    // ── Chunky 1980s torus rim (rotated +90° around X so it stands in the XY plane!) ──
    this.rim = MeshBuilder.CreateTorus(
      'steeringWheel_rim',
      { diameter: 0.34, thickness: 0.028, tessellation: 28 },
      scene,
    );
    this.rim.parent = this.root;
    this.rim.rotation.x = Math.PI / 2;
    this.rim.material = rimMat;
    this.rim.isPickable = false;

    // ── Boxy 1980s central horn pad + steering boss ──
    this.hub = MeshBuilder.CreateBox(
      'steeringWheel_hub',
      { width: 0.125, height: 0.072, depth: 0.036 },
      scene,
    );
    this.hub.parent = this.root;
    this.hub.position.set(0, -0.015, 0.01);
    this.hub.material = materials.dashboard;
    this.hub.isPickable = false;

    // ── Steering column stalk extending into the dashboard ──
    const column = MeshBuilder.CreateCylinder(
      'steeringWheel_column',
      { diameter: 0.068, height: 0.18, tessellation: 10 },
      scene,
    );
    column.parent = this.columnTilt;
    column.rotation.x = Math.PI / 2;
    column.position.set(0, -0.01, 0.1);
    column.material = materials.dashboard;
    column.isPickable = false;
    this.extras.push(column);

    // ── Lower-side + bottom spokes (leaving the upper half wide open for gauges!) ──
    const spokeSpecs: ReadonlyArray<{ angle: number; radius: number; len: number }> = [
      { angle: -0.22, radius: 0.1, len: 0.13 },
      { angle: Math.PI + 0.22, radius: 0.1, len: 0.13 },
      { angle: -Math.PI / 2, radius: 0.095, len: 0.13 },
    ];
    for (let i = 0; i < spokeSpecs.length; i++) {
      const spec = spokeSpecs[i]!;
      const spoke = MeshBuilder.CreateBox(
        `steeringWheel_spoke_${i}`,
        { width: 0.028, height: spec.len, depth: 0.018 },
        scene,
      );
      spoke.parent = this.root;
      spoke.position.set(
        Math.cos(spec.angle) * spec.radius,
        Math.sin(spec.angle) * spec.radius - 0.01,
        0.008,
      );
      spoke.rotation.z = spec.angle - Math.PI / 2;
      spoke.material = rimMat;
      spoke.isPickable = false;
      this.spokes.push(spoke);
    }

    // ── Stylized driver hands gripping 9:45-and-2:15 on the rim (rotate with wheel!) ──
    for (const side of [-1, 1]) {
      const tag = side < 0 ? 'L' : 'R';
      const palm = MeshBuilder.CreateBox(
        `steeringWheel_hand_${tag}`,
        { width: 0.058, height: 0.068, depth: 0.048 },
        scene,
      );
      palm.parent = this.root;
      palm.position.set(side * 0.158, 0.062, -0.012);
      palm.rotation.z = side * -0.28;
      palm.material = handMat;
      palm.isPickable = false;
      this.extras.push(palm);

      const thumb = MeshBuilder.CreateBox(
        `steeringWheel_thumb_${tag}`,
        { width: 0.024, height: 0.036, depth: 0.024 },
        scene,
      );
      thumb.parent = this.root;
      thumb.position.set(side * 0.132, 0.082, -0.02);
      thumb.rotation.z = side * 0.45;
      thumb.material = handMat;
      thumb.isPickable = false;
      this.extras.push(thumb);

      const wrist = MeshBuilder.CreateCylinder(
        `steeringWheel_wrist_${tag}`,
        { diameterTop: 0.052, diameterBottom: 0.068, height: 0.22, tessellation: 8 },
        scene,
      );
      wrist.parent = this.root;
      wrist.position.set(side * 0.205, -0.018, -0.088);
      wrist.rotation.set(0.68, 0, side * 0.36);
      wrist.material = sleeveMat;
      wrist.isPickable = false;
      this.extras.push(wrist);
    }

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

    this.currentAngleDeg = moveTowardExp(
      this.currentAngleDeg,
      targetDeg,
      this.config.smoothing,
      dt,
    );

    this.root.rotation.z = (this.currentAngleDeg * Math.PI) / 180;
  }

  dispose(): void {
    this.rim.dispose();
    this.hub.dispose();
    for (const spoke of this.spokes) {
      spoke.dispose();
    }
    this.spokes.length = 0;
    for (const extra of this.extras) {
      extra.dispose();
    }
    this.extras.length = 0;
    this.root.dispose();
    this.columnTilt.dispose();
  }
}
