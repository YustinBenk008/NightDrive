import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { IDisposable } from '@/rendering/lifecycle/DisposableStore';
import type { CabinAnchorRegistry } from '@/rendering/vehicle/CabinAnchorPoints';

import type { VehicleMotionState } from '@/vehicle/VehicleMotionState';
import { moveTowardExp } from '@/camera/CameraMath';
import { speedometerNeedleAngle } from '@/rendering/vehicle/InstrumentMath';

/** Configuration for the instrument cluster visuals. */
export interface InstrumentClusterConfig {
  readonly speedometer: { readonly minKph: number; readonly maxKph: number };
  readonly tachometer: { readonly minRpm: number; readonly maxRpm: number };
}

/** All materials required by the instrument cluster. */
export interface InstrumentClusterMaterials {
  readonly dashboard: StandardMaterial;
  readonly amberInstrument: StandardMaterial;
  readonly greenIndicator: StandardMaterial;
  readonly redWarning: StandardMaterial;
  readonly metal: StandardMaterial;
}

/** Angular sweep for the tachometer needle, matching speedometer convention. */
const TACH_MAX_SWEEP_RAD = (5 * Math.PI) / 6;

/** Exponential damping rate for analog gauge needles (1/s). */
const NEEDLE_SMOOTHING = 12;

/**
 * Visual representation of the instrument cluster: speedometer gauge,
 * tachometer gauge, and status indicators (headlights, handbrake, direction).
 *
 * All update methods modify mesh visibility/rotation only — no allocations.
 */
export class InstrumentClusterVisual implements IDisposable {
  private readonly root: TransformNode;
  private readonly speedGauge: Mesh;
  private readonly speedNeedle: Mesh;
  private readonly speedTickMarks: Mesh[] = [];
  private readonly tachGauge: Mesh;
  private readonly tachNeedle: Mesh;
  private readonly tachTickMarks: Mesh[] = [];
  private readonly headlightIndicator: Mesh;
  private readonly handbrakeIndicator: Mesh;
  private readonly directionIndicator: Mesh;
  private readonly config: InstrumentClusterConfig;
  private currentSpeedAngle = 0;
  private currentTachAngle = 0;

  constructor(
    scene: Scene,
    anchors: CabinAnchorRegistry,
    materials: InstrumentClusterMaterials,
    config: InstrumentClusterConfig,
  ) {
    this.config = config;
    this.root = new TransformNode('instrumentCluster_root', scene);
    this.root.parent = anchors.root;

    // ── Speedometer gauge face ──
    const speedAnchor = anchors.get('speedometer');
    this.speedGauge = MeshBuilder.CreateCylinder(
      'instrumentCluster_speedGauge',
      { diameter: 0.12, height: 0.015, tessellation: 24 },
      scene,
    );
    this.speedGauge.parent = this.root;
    this.speedGauge.position.set(
      speedAnchor.position.x,
      speedAnchor.position.y,
      speedAnchor.position.z,
    );
    this.speedGauge.rotation.x = Math.PI / 2; // face the driver
    this.speedGauge.material = materials.dashboard;
    this.speedGauge.scaling.set(1, 1, 0.3);

    // ── Speedometer needle ──
    this.speedNeedle = MeshBuilder.CreateBox(
      'instrumentCluster_speedNeedle',
      { width: 0.003, height: 0.045, depth: 0.003 },
      scene,
    );
    this.speedNeedle.parent = this.root;
    this.speedNeedle.position.set(
      speedAnchor.position.x,
      speedAnchor.position.y,
      speedAnchor.position.z + 0.01,
    );
    this.speedNeedle.material = materials.amberInstrument;
    // Needle pivots from its bottom edge (offset pivot).
    this.speedNeedle.setPivotPoint(new Vector3(0, -0.022, 0));

    // ── Speedometer tick marks (5 major ticks) ──
    for (let i = 0; i <= 4; i++) {
      const tick = MeshBuilder.CreateBox(
        `instrumentCluster_speedTick_${i}`,
        { width: 0.002, height: 0.01, depth: 0.002 },
        scene,
      );
      tick.parent = this.root;
      const tickAngle = -Math.PI / 3 + (i / 4) * ((2 * Math.PI) / 3); // sweep from −60° to +60°
      const tickRadius = 0.05;
      tick.position.set(
        speedAnchor.position.x + Math.cos(tickAngle) * tickRadius,
        speedAnchor.position.y + Math.sin(tickAngle) * tickRadius,
        speedAnchor.position.z + 0.01,
      );
      tick.material = materials.amberInstrument;
      this.speedTickMarks.push(tick);
    }

    // ── Tachometer gauge face ──
    const tachAnchor = anchors.get('tachometer');
    this.tachGauge = MeshBuilder.CreateCylinder(
      'instrumentCluster_tachGauge',
      { diameter: 0.12, height: 0.015, tessellation: 24 },
      scene,
    );
    this.tachGauge.parent = this.root;
    this.tachGauge.position.set(
      tachAnchor.position.x,
      tachAnchor.position.y,
      tachAnchor.position.z,
    );
    this.tachGauge.rotation.x = Math.PI / 2;
    this.tachGauge.material = materials.dashboard;
    this.tachGauge.scaling.set(1, 1, 0.3);

    // ── Tachometer needle ──
    this.tachNeedle = MeshBuilder.CreateBox(
      'instrumentCluster_tachNeedle',
      { width: 0.003, height: 0.045, depth: 0.003 },
      scene,
    );
    this.tachNeedle.parent = this.root;
    this.tachNeedle.position.set(
      tachAnchor.position.x,
      tachAnchor.position.y,
      tachAnchor.position.z + 0.01,
    );
    this.tachNeedle.material = materials.amberInstrument;
    this.tachNeedle.setPivotPoint(new Vector3(0, -0.022, 0));

    // ── Tachometer tick marks (5 major ticks) ──
    for (let i = 0; i <= 4; i++) {
      const tick = MeshBuilder.CreateBox(
        `instrumentCluster_tachTick_${i}`,
        { width: 0.002, height: 0.01, depth: 0.002 },
        scene,
      );
      tick.parent = this.root;
      const tickAngle = -Math.PI / 3 + (i / 4) * ((2 * Math.PI) / 3);
      const tickRadius = 0.05;
      tick.position.set(
        tachAnchor.position.x + Math.cos(tickAngle) * tickRadius,
        tachAnchor.position.y + Math.sin(tickAngle) * tickRadius,
        tachAnchor.position.z + 0.01,
      );
      tick.material = materials.amberInstrument;
      this.tachTickMarks.push(tick);
    }

    // ── Headlight indicator (green) ──
    this.headlightIndicator = MeshBuilder.CreateBox(
      'instrumentCluster_headlight',
      { width: 0.015, height: 0.01, depth: 0.003 },
      scene,
    );
    this.headlightIndicator.parent = this.root;
    this.headlightIndicator.position.set(
      speedAnchor.position.x + 0.05,
      speedAnchor.position.y - 0.06,
      speedAnchor.position.z + 0.01,
    );
    this.headlightIndicator.material = materials.greenIndicator;
    this.headlightIndicator.setEnabled(false);

    // ── Handbrake indicator (red) ──
    this.handbrakeIndicator = MeshBuilder.CreateBox(
      'instrumentCluster_handbrake',
      { width: 0.015, height: 0.01, depth: 0.003 },
      scene,
    );
    this.handbrakeIndicator.parent = this.root;
    this.handbrakeIndicator.position.set(
      tachAnchor.position.x - 0.05,
      tachAnchor.position.y - 0.06,
      tachAnchor.position.z + 0.01,
    );
    this.handbrakeIndicator.material = materials.redWarning;
    this.handbrakeIndicator.setEnabled(false);

    // ── Direction indicator (amber text placeholder) ──
    this.directionIndicator = MeshBuilder.CreateBox(
      'instrumentCluster_direction',
      { width: 0.025, height: 0.008, depth: 0.003 },
      scene,
    );
    this.directionIndicator.parent = this.root;
    this.directionIndicator.position.set(
      (speedAnchor.position.x + tachAnchor.position.x) / 2,
      speedAnchor.position.y - 0.06,
      speedAnchor.position.z + 0.01,
    );
    this.directionIndicator.material = materials.amberInstrument;
    this.directionIndicator.setEnabled(false);
  }

  /**
   * Updates needle rotations and indicator visibilities from the motion state.
   *
   * @param motion      - Current vehicle motion state.
   * @param estimatedRpm - Estimated RPM from EstimatedEngineSpeedSource.
   * @param dt          - Delta time in seconds.
   */
  update(motion: VehicleMotionState, estimatedRpm: number, dt: number): void {
    // Speedometer needle rotation (exponentially smoothed).
    const targetSpeedAngle = speedometerNeedleAngle(
      motion.speedKilometersPerHour,
      this.config.speedometer,
    );
    this.currentSpeedAngle = moveTowardExp(
      this.currentSpeedAngle,
      targetSpeedAngle,
      NEEDLE_SMOOTHING,
      dt,
    );
    this.speedNeedle.rotation.z = -this.currentSpeedAngle; // negative for correct sweep direction

    // Tachometer needle rotation (exponentially smoothed).
    const tachRange = this.config.tachometer.maxRpm - this.config.tachometer.minRpm;
    const tachClamped = Math.min(
      Math.max(estimatedRpm, this.config.tachometer.minRpm),
      this.config.tachometer.maxRpm,
    );
    const tachT = tachRange > 0 ? (tachClamped - this.config.tachometer.minRpm) / tachRange : 0;
    const targetTachAngle = tachT * TACH_MAX_SWEEP_RAD;
    this.currentTachAngle = moveTowardExp(
      this.currentTachAngle,
      targetTachAngle,
      NEEDLE_SMOOTHING,
      dt,
    );
    this.tachNeedle.rotation.z = -this.currentTachAngle;

    // Handbrake indicator — visible when handbrake is engaged.
    this.handbrakeIndicator.setEnabled(motion.handbrake);

    // Headlight indicator — placeholder: always on (will be driven by a future lights system).
    // For now, we show it when headlights would realistically be on (night / low light).
    // Since there's no light system yet, keep it disabled until Task 10 wiring.
    this.headlightIndicator.setEnabled(false);

    // Direction indicator — show direction letter.
    switch (motion.direction) {
      case 'forward':
        this.directionIndicator.setEnabled(motion.speedKilometersPerHour > 0.5);
        break;
      case 'reverse':
        this.directionIndicator.setEnabled(true);
        break;
      case 'neutral':
        this.directionIndicator.setEnabled(true);
        break;
    }
  }

  dispose(): void {
    this.speedGauge.dispose();
    this.speedNeedle.dispose();
    for (const tick of this.speedTickMarks) {
      tick.dispose();
    }
    this.speedTickMarks.length = 0;

    this.tachGauge.dispose();
    this.tachNeedle.dispose();
    for (const tick of this.tachTickMarks) {
      tick.dispose();
    }
    this.tachTickMarks.length = 0;

    this.headlightIndicator.dispose();
    this.handbrakeIndicator.dispose();
    this.directionIndicator.dispose();
    this.root.dispose();
  }
}
