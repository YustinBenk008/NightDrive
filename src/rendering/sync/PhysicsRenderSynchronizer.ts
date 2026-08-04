import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Quaternion } from '@babylonjs/core/Maths/math.vector';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { IDisposable } from '@/rendering/lifecycle/DisposableStore';

export class PhysicsRenderSynchronizer implements IDisposable {
  private readonly node: TransformNode;
  private readonly posA = new Vector3();
  private readonly posB = new Vector3();
  private readonly rotA = new Quaternion();
  private readonly rotB = new Quaternion();
  private readonly rotOut = new Quaternion();

  constructor(node: TransformNode) {
    this.node = node;
    this.posA.setAll(0);
    this.posB.setAll(0);
    this.rotA.set(0, 0, 0, 1);
    this.rotB.set(0, 0, 0, 1);
    this.node.rotationQuaternion ??= new Quaternion();
  }

  capturePrevious(): void {
    this.posA.copyFrom(this.posB);
    this.rotA.copyFrom(this.rotB);
  }

  captureCurrent(pos: Vector3, rot: Quaternion): void {
    this.posB.copyFrom(pos);
    this.rotB.copyFrom(rot);
  }

  applyInterpolation(alpha: number): void {
    Vector3.LerpToRef(this.posA, this.posB, alpha, this.node.position);
    Quaternion.SlerpToRef(this.rotA, this.rotB, alpha, this.rotOut);
    this.node.rotationQuaternion!.copyFrom(this.rotOut);
  }

  reset(
    pos: { x: number; y: number; z: number },
    rot: { x: number; y: number; z: number; w: number },
  ): void {
    this.posA.set(pos.x, pos.y, pos.z);
    this.posB.copyFrom(this.posA);
    this.rotA.set(rot.x, rot.y, rot.z, rot.w);
    this.rotB.copyFrom(this.rotA);
    this.node.position.copyFrom(this.posA);
    this.node.rotationQuaternion!.copyFrom(this.rotA);
  }

  dispose(): void {}
}
