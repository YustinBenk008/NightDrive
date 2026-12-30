import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { CabinConfig } from '@/config/cabinConfig';
import { CabinAnchorRegistry } from '@/rendering/vehicle/CabinAnchorPoints';
import { createCabinMaterials } from '@/rendering/vehicle/CabinMaterials';
import type { CabinMaterialSet } from '@/rendering/vehicle/CabinMaterials';
import { DashboardVisual } from '@/rendering/vehicle/DashboardVisual';
import type { IDisposable } from '@/rendering/lifecycle/DisposableStore';
import type { VehicleMotionState } from '@/vehicle/VehicleMotionState';

/** Interface for objects that can toggle their mesh visibility (e.g. wheel visuals). */
export interface WheelVisualController {
  setVisible(visible: boolean): void;
}

/**
 * Owns the placeholder cabin geometry that the first-person driver camera
 * sees from inside.  The cabin root is parented to the vehicle's
 * `vehicleVisualRoot` so it moves and rotates with the chassis.
 *
 * In **driver mode** the cabin and hood are visible while the chassis mesh
 * and wheel visuals are hidden.  In **chase / debug mode** the chassis and
 * wheels are shown and the cabin is hidden.
 */
export class VehicleCabinVisual implements IDisposable {
  private readonly cabinRoot: TransformNode;
  private readonly anchorRegistry: CabinAnchorRegistry;
  private readonly materials: Readonly<CabinMaterialSet>;
  private readonly dashboard: DashboardVisual;
  private readonly chassisMesh: TransformNode | null;
  private readonly wheelVisuals: WheelVisualController | undefined;

  constructor(
    scene: Scene,
    vehicleRoot: TransformNode,
    config: CabinConfig,
    wheelVisuals?: WheelVisualController,
  ) {
    this.wheelVisuals = wheelVisuals;

    // Find the chassis mesh (named 'chassis') among the vehicle root children.
    this.chassisMesh =
      (vehicleRoot.getChildren((node) => node.name === 'chassis', false)[0] as
        TransformNode | undefined) ?? null;

    // Build the anchor registry (creates its own 'cabinRoot' TransformNode).
    this.anchorRegistry = new CabinAnchorRegistry(scene, config);
    this.cabinRoot = this.anchorRegistry.root;
    this.cabinRoot.parent = vehicleRoot;

    // Create shared cabin materials once and expose them to sub-visuals.
    this.materials = createCabinMaterials(scene, config.palette);

    // Build the placeholder cabin geometry.
    this.dashboard = new DashboardVisual(
      scene,
      this.cabinRoot,
      this.materials,
      this.anchorRegistry,
    );

    // Default to chase / debug visibility (cabin hidden).
    this.setDriverVisibility(false);
  }

  /**
   * Toggles visibility between first-person driver mode and chase / debug mode.
   *
   * - **Driver**: hides chassis mesh + wheel visuals, shows cabin + hood.
   * - **Chase/debug**: shows chassis mesh + wheel visuals, hides cabin.
   */
  setDriverVisibility(isDriver: boolean): void {
    if (this.chassisMesh) {
      this.chassisMesh.setEnabled(!isDriver);
    }
    this.wheelVisuals?.setVisible(!isDriver);
    this.cabinRoot.setEnabled(isDriver);
  }

  /** Hook for future instrument animations (steering wheel rotation, etc.). */
  update(_motionState?: VehicleMotionState, _input?: unknown, _dt?: number): void {
    // Reserved for Task 8 (instruments) and later tasks.
  }

  /** The anchor registry for looking up anchor TransformNodes by name. */
  get anchors(): CabinAnchorRegistry {
    return this.anchorRegistry;
  }

  /** The shared cabin material set owned by this visual. */
  get materialSet(): Readonly<CabinMaterialSet> {
    return this.materials;
  }

  /** The cabin root TransformNode (parented to vehicleRoot). */
  get root(): TransformNode {
    return this.cabinRoot;
  }

  dispose(): void {
    this.dashboard.dispose();
    this.cabinRoot.dispose(false, true);
    for (const mat of Object.values(this.materials)) {
      mat.dispose();
    }
  }
}
