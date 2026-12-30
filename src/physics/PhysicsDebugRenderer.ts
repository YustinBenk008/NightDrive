import RAPIER from '@dimforge/rapier3d-compat';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Quaternion } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { IDisposable } from '@/rendering/lifecycle/DisposableStore';

/**
 * Renders every physics collider as a wireframe box.
 *
 * Meshes are pooled in a cache keyed by the Rapier collider handle: a mesh is
 * created only when a new collider appears, reused (position/rotation/scaling
 * updated) while it exists, and hidden (retained for reuse) when the collider
 * disappears. A single shared material is used for every box, created once on
 * the first `update()`, so nothing is allocated or disposed per frame.
 */
export class PhysicsDebugRenderer implements IDisposable {
  private readonly cache = new Map<number, Mesh>();
  private sensorMat: StandardMaterial | null = null;
  private bodyMat: StandardMaterial | null = null;
  private visible = false;

  enable(): void {
    this.visible = true;
  }

  disable(): void {
    this.visible = false;
    this.clearMeshes();
  }

  isEnabled(): boolean {
    return this.visible;
  }

  update(scene: Scene, world: RAPIER.World): void {
    if (!this.visible) {
      this.clearMeshes();
      return;
    }

    // Create the two shared materials on first use (once per lifetime).
    if (!this.sensorMat || !this.bodyMat) {
      this.sensorMat = new StandardMaterial('dbgSensorMat', scene);
      this.sensorMat.diffuseColor = new Color3(0, 1, 0);
      this.sensorMat.alpha = 0.3;
      this.sensorMat.wireframe = true;

      this.bodyMat = new StandardMaterial('dbgBodyMat', scene);
      this.bodyMat.diffuseColor = new Color3(1, 0.3, 0);
      this.bodyMat.alpha = 0.3;
      this.bodyMat.wireframe = true;
    }
    const sensorMat = this.sensorMat;
    const bodyMat = this.bodyMat;

    const seen = new Set<number>();

    world.forEachCollider((collider) => {
      const parent = collider.parent();
      if (!parent) return;

      const handle = collider.handle;
      seen.add(handle);

      const he = collider.halfExtents();
      const isSensor = collider.isSensor();

      let box = this.cache.get(handle);
      if (!box) {
        box = MeshBuilder.CreateBox(`dbg_${handle}`, { size: 1 }, scene);
        box.rotationQuaternion = new Quaternion();
        box.material = isSensor ? sensorMat : bodyMat;
        this.cache.set(handle, box);
      }

      const t = parent.translation();
      const r = parent.rotation();
      box.position.set(t.x, t.y, t.z);
      if (!box.rotationQuaternion) {
        box.rotationQuaternion = new Quaternion(r.x, r.y, r.z, r.w);
      } else {
        box.rotationQuaternion.set(r.x, r.y, r.z, r.w);
      }
      box.scaling.set(he.x * 2, he.y * 2, he.z * 2);
      box.material = isSensor ? sensorMat : bodyMat;
      box.isVisible = true;
    });

    // Hide meshes whose collider disappeared so the pool is retained.
    for (const [handle, mesh] of this.cache) {
      if (!seen.has(handle)) {
        mesh.isVisible = false;
      }
    }
  }

  private clearMeshes(): void {
    for (const mesh of this.cache.values()) {
      mesh.isVisible = false;
    }
  }

  dispose(): void {
    this.visible = false;
    for (const mesh of this.cache.values()) {
      mesh.dispose();
    }
    this.cache.clear();
    this.sensorMat?.dispose();
    this.bodyMat?.dispose();
    this.sensorMat = null;
    this.bodyMat = null;
  }
}
