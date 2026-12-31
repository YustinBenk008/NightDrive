import { Color3 } from '@babylonjs/core/Maths/math.color';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { IDisposable } from '@/rendering/lifecycle/DisposableStore';
import type { Vec3 } from '@/road';

const BEAM_HEIGHT = 28;

/**
 * Lightweight 3D amber checkpoint beacon visible through the night fog.
 * Uses pure emissive materials (no extra dynamic PointLight) so it has
 * minimal fill/shader cost even under software WebGL.
 */
export class DeliveryBeaconVisual implements IDisposable {
  private readonly root: TransformNode;
  private readonly beam: Mesh;
  private readonly ring: Mesh;
  private readonly beamMat: StandardMaterial;
  private readonly ringMat: StandardMaterial;
  private active = false;

  constructor(scene: Scene) {
    this.root = new TransformNode('deliveryBeacon_root', scene);

    this.beamMat = new StandardMaterial('deliveryBeacon_beamMat', scene);
    this.beamMat.diffuseColor = Color3.Black();
    this.beamMat.specularColor = Color3.Black();
    this.beamMat.emissiveColor = new Color3(0.92, 0.78, 0.48);
    this.beamMat.alpha = 0.16;
    this.beamMat.backFaceCulling = false;
    this.beamMat.disableLighting = true;

    this.ringMat = new StandardMaterial('deliveryBeacon_ringMat', scene);
    this.ringMat.diffuseColor = Color3.Black();
    this.ringMat.specularColor = Color3.Black();
    this.ringMat.emissiveColor = new Color3(0.95, 0.84, 0.56);
    this.ringMat.disableLighting = true;

    this.beam = MeshBuilder.CreateCylinder(
      'deliveryBeacon_beam',
      { height: BEAM_HEIGHT, diameterTop: 0.7, diameterBottom: 2.2, tessellation: 8 },
      scene,
    );
    this.beam.parent = this.root;
    this.beam.position.y = BEAM_HEIGHT * 0.5;
    this.beam.material = this.beamMat;
    this.beam.isPickable = false;

    this.ring = MeshBuilder.CreateTorus(
      'deliveryBeacon_ring',
      { diameter: 7.0, thickness: 0.22, tessellation: 18 },
      scene,
    );
    this.ring.parent = this.root;
    this.ring.position.y = 0.3;
    this.ring.material = this.ringMat;
    this.ring.isPickable = false;

    this.root.setEnabled(false);
  }

  setTarget(position: Vec3 | null): void {
    if (!position) {
      this.active = false;
      this.root.setEnabled(false);
      return;
    }
    this.active = true;
    this.root.position.set(position.x, position.y, position.z);
    this.root.setEnabled(true);
  }

  update(elapsedSeconds: number): void {
    if (!this.active) return;
    const pulse = 1 + 0.08 * Math.sin(elapsedSeconds * 3.2);
    this.ring.scaling.set(pulse, 1, pulse);
  }

  dispose(): void {
    this.active = false;
    this.beam.dispose();
    this.ring.dispose();
    this.beamMat.dispose();
    this.ringMat.dispose();
    this.root.dispose();
  }
}
