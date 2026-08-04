import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { IDisposable } from '@/rendering/lifecycle/DisposableStore';
import type { WheelStateData } from '@/vehicle/WheelState';

/**
 * Draws a marker at each wheel contact point. Toggled with F3 to verify
 * the raycast suspension is tracking the ground correctly.
 *
 * Materials are created once in the constructor and the marker spheres are a
 * fixed pool (one per wheel) that are repositioned each frame — nothing is
 * allocated or disposed inside `update()`.
 */
export class WheelDebugRenderer implements IDisposable {
  private readonly meshes: Mesh[] = [];
  private readonly contactMat: StandardMaterial;
  private readonly airMat: StandardMaterial;
  private visible = false;

  constructor(scene: Scene, wheelCount = 4) {
    // Materials are created once and reused for the lifetime of the renderer.
    this.contactMat = new StandardMaterial('wheelDbgContact', scene);
    this.contactMat.diffuseColor = new Color3(0, 1, 0);
    this.contactMat.wireframe = true;
    this.contactMat.alpha = 0.8;

    this.airMat = new StandardMaterial('wheelDbgAir', scene);
    this.airMat.diffuseColor = new Color3(1, 0.3, 0);
    this.airMat.wireframe = true;
    this.airMat.alpha = 0.8;

    for (let i = 0; i < wheelCount; i++) {
      const mesh = MeshBuilder.CreateSphere(
        `wheelDbg_${i}`,
        { diameter: 0.25, segments: 4 },
        scene,
      );
      mesh.isVisible = false;
      this.meshes.push(mesh);
    }
  }

  enable(): void {
    this.visible = true;
  }

  disable(): void {
    this.visible = false;
    this.clearMarkers();
  }

  isEnabled(): boolean {
    return this.visible;
  }

  update(states: readonly WheelStateData[]): void {
    if (!this.visible) {
      this.clearMarkers();
      return;
    }

    const count = Math.min(states.length, this.meshes.length);
    for (let i = 0; i < count; i++) {
      const st = states[i]!;
      const mesh = this.meshes[i]!;
      mesh.position.set(st.worldContact.x, st.worldContact.y, st.worldContact.z);
      mesh.material = st.contact ? this.contactMat : this.airMat;
      mesh.isVisible = true;
    }
    // Any extra pooled markers are hidden.
    for (let i = count; i < this.meshes.length; i++) {
      this.meshes[i]!.isVisible = false;
    }
  }

  private clearMarkers(): void {
    for (const m of this.meshes) {
      m.isVisible = false;
    }
  }

  dispose(): void {
    this.disable();
    this.contactMat.dispose();
    this.airMat.dispose();
    for (const m of this.meshes) {
      m.dispose();
    }
    this.meshes.length = 0;
  }
}
