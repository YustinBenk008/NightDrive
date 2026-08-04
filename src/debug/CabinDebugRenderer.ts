import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { VehicleCabinVisual } from '@/rendering/vehicle/VehicleCabinVisual';
import type { CabinAnchorName } from '@/rendering/vehicle/CabinAnchorPoints';
import type { IDisposable } from '@/rendering/lifecycle/DisposableStore';

const ANCHOR_NAMES: CabinAnchorName[] = [
  'driverCamera',
  'steeringWheel',
  'speedometer',
  'tachometer',
  'radio',
  'digitalClock',
  'centerMirror',
  'leftMirror',
  'rightMirror',
  'note',
  'map',
  'dogFigurine',
  'gearLever',
  'handbrake',
  'passengerSeat',
  'rearSeats',
];

/** Key anchors to label with a floating text plane. */
const LABELED_ANCHORS: readonly CabinAnchorName[] = [
  'driverCamera',
  'steeringWheel',
  'speedometer',
];

/** Small coloured spheres placed at each cabin anchor for visual debugging. */
export class CabinDebugRenderer implements IDisposable {
  private readonly allMeshes: Mesh[] = [];
  private visible = false;

  constructor(scene: Scene, cabinVisual: VehicleCabinVisual) {
    // --- Anchor sphere markers ---
    const markerMat = new StandardMaterial('cabinDbgMarker', scene);
    markerMat.diffuseColor = new Color3(0.2, 0.8, 1);
    markerMat.wireframe = true;
    markerMat.alpha = 0.75;

    for (const name of ANCHOR_NAMES) {
      const node = cabinVisual.anchors.get(name);
      const sphere = MeshBuilder.CreateSphere(
        `cabinDbg_${name}`,
        { diameter: 0.08, segments: 4 },
        scene,
      );
      sphere.parent = node;
      sphere.position.set(0, 0, 0);
      sphere.material = markerMat;
      this.allMeshes.push(sphere);
    }

    // --- RGB axis lines at cabin root (X=red, Y=green, Z=blue) ---
    const root = cabinVisual.root;
    const axisLength = 0.6;
    const axisThickness = 0.012;
    const rgb = [
      { color: new Color3(1, 0, 0), dir: 'x' as const, offset: { x: axisLength / 2, y: 0, z: 0 } },
      { color: new Color3(0, 1, 0), dir: 'y' as const, offset: { x: 0, y: axisLength / 2, z: 0 } },
      { color: new Color3(0, 0, 1), dir: 'z' as const, offset: { x: 0, y: 0, z: axisLength / 2 } },
    ];

    for (const { color, dir, offset } of rgb) {
      const mat = new StandardMaterial(`cabinDbgAxis_${dir}`, scene);
      mat.diffuseColor = color;
      mat.emissiveColor = color.scale(0.3);

      const box = MeshBuilder.CreateBox(
        `cabinDbgAxis_${dir}`,
        {
          width: dir === 'x' ? axisLength : axisThickness,
          height: dir === 'y' ? axisLength : axisThickness,
          depth: dir === 'z' ? axisLength : axisThickness,
        },
        scene,
      );
      box.parent = root;
      box.position.set(offset.x, offset.y, offset.z);
      box.material = mat;
      this.allMeshes.push(box);
    }

    // --- Cabin bounds wireframe box ---
    // Known cabin dimensions: width 1.55, height 1.1, length 3.1.
    // The cabin root is centred at x=0, y=0 is the floor, z=0 is the middle.
    const cabinHeight = 1.1;

    const boundsMat = new StandardMaterial('cabinDbgBounds', scene);
    boundsMat.diffuseColor = new Color3(1, 1, 0);
    boundsMat.wireframe = true;
    boundsMat.alpha = 0.4;

    const bounds = MeshBuilder.CreateBox(
      'cabinDbgBounds',
      { width: 1.55, height: cabinHeight, depth: 3.1 },
      scene,
    );
    bounds.parent = root;
    bounds.position.set(0, cabinHeight / 2, 0);
    bounds.material = boundsMat;
    this.allMeshes.push(bounds);

    // --- Labelled planes for key anchor points ---
    for (const name of LABELED_ANCHORS) {
      const node = cabinVisual.anchors.get(name);
      const plane = MeshBuilder.CreatePlane(
        `cabinDbgLabel_${name}`,
        { width: 0.3, height: 0.08 },
        scene,
      );
      plane.parent = node;
      plane.position.set(0, 0.06, 0);

      const texSize = 128;
      const tex = new DynamicTexture(
        `cabinDbgTex_${name}`,
        { width: texSize * 3, height: texSize },
        scene,
        false,
      );
      tex.drawText(name, null, null, 'bold 32px monospace', '#0f0', 'rgba(0,0,0,0.7)', false, true);

      const labelMat = new StandardMaterial(`cabinDbgLabelMat_${name}`, scene);
      labelMat.diffuseTexture = tex;
      labelMat.emissiveTexture = tex;
      labelMat.backFaceCulling = false;
      labelMat.disableLighting = true;
      plane.material = labelMat;

      this.allMeshes.push(plane);
    }

    // Start hidden
    this.setVisible(false);
  }

  /** Flips the visibility of all debug meshes. */
  toggle(): void {
    this.setVisible(!this.visible);
  }

  /** Returns whether the debug renderer is currently showing. */
  isEnabled(): boolean {
    return this.visible;
  }

  /**
   * Per-frame hook — currently only toggles visibility.  All meshes are
   * allocated once at construction so there is no per-frame allocation.
   */
  update(): void {
    // Visibility is managed by toggle(); no per-frame mesh creation needed.
  }

  /** Disposes all debug meshes and materials. */
  dispose(): void {
    for (const mesh of this.allMeshes) {
      mesh.material?.dispose();
      mesh.dispose();
    }
    this.allMeshes.length = 0;
  }

  private setVisible(on: boolean): void {
    this.visible = on;
    for (const mesh of this.allMeshes) {
      mesh.setEnabled(on);
    }
  }
}
