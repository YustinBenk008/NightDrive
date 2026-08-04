import RAPIER from '@dimforge/rapier3d-compat';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Quaternion } from '@babylonjs/core/Maths/math.vector';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { IDisposable } from '@/rendering/lifecycle/DisposableStore';
import { PhysicsRenderSynchronizer } from '@/rendering/sync/PhysicsRenderSynchronizer';
import type { ChassisConfig } from './ChassisConfig';
import type { ChassisStateData } from './ChassisState';
import { zeroChassisState, isUpsideDown } from './ChassisState';

const _v3 = new Vector3();
const _q = new Quaternion();

export class ChassisController implements IDisposable {
  private readonly body: RAPIER.RigidBody;
  private readonly mesh: Mesh;
  private readonly sync: PhysicsRenderSynchronizer;
  private readonly config: ChassisConfig;
  private readonly world: RAPIER.World;
  private state: ChassisStateData;

  constructor(world: RAPIER.World, config: ChassisConfig, scene: Scene) {
    this.world = world;
    this.config = config;
    this.state = zeroChassisState();

    const hw = config.size.width / 2;
    const hh = config.size.height / 2;
    const hl = config.size.length / 2;

    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(config.spawnPosition.x, config.spawnPosition.y, config.spawnPosition.z)
      .setCanSleep(config.canSleep);
    this.body = world.createRigidBody(bodyDesc);

    this.body.setLinearDamping(config.linearDamping);
    this.body.setAngularDamping(config.angularDamping);

    const colliderDesc = RAPIER.ColliderDesc.cuboid(hw, hh, hl);
    colliderDesc.setFriction(config.friction);
    colliderDesc.setRestitution(config.restitution);
    colliderDesc.setMass(config.massKg);
    world.createCollider(colliderDesc, this.body);

    this.mesh = MeshBuilder.CreateBox(
      'chassis',
      {
        width: config.size.width,
        height: config.size.height,
        depth: config.size.length,
      },
      scene,
    );

    const mat = new StandardMaterial('chassisMat', scene);
    mat.diffuseColor = new Color3(0.3, 0.25, 0.2);
    mat.specularColor = Color3.Black();
    this.mesh.material = mat;

    this.sync = new PhysicsRenderSynchronizer(this.mesh);
    this.sync.reset(config.spawnPosition, config.spawnRotation);
  }

  getBody(): RAPIER.RigidBody {
    return this.body;
  }

  getMesh(): Mesh {
    return this.mesh;
  }

  getState(): ChassisStateData {
    return this.state;
  }

  captureAfterStep(): void {
    this.sync.capturePrevious();

    const t = this.body.translation();
    const r = this.body.rotation();
    _v3.set(t.x, t.y, t.z);
    _q.set(r.x, r.y, r.z, r.w);
    this.sync.captureCurrent(_v3, _q);

    const lv = this.body.linvel();
    const av = this.body.angvel();
    const grounded = t.y <= this.config.spawnPosition.y + 0.15;

    const upsideDown = isUpsideDown(
      { x: r.x, y: r.y, z: r.z, w: r.w },
      this.config.upsideDownThreshold,
    );

    this.state = {
      position: { x: t.x, y: t.y, z: t.z },
      rotation: { x: r.x, y: r.y, z: r.z, w: r.w },
      linearVelocity: { x: lv.x, y: lv.y, z: lv.z },
      angularVelocity: { x: av.x, y: av.y, z: av.z },
      grounded,
      upsideDown,
      sleeping: this.body.isSleeping(),
    };
  }

  applyInterpolation(alpha: number): void {
    this.sync.applyInterpolation(alpha);
  }

  reset(): void {
    const sp = this.config.spawnPosition;
    const sr = this.config.spawnRotation;
    this.body.setTranslation({ x: sp.x, y: sp.y, z: sp.z }, true);
    this.body.setRotation(sr, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.body.wakeUp();
    this.sync.reset(sp, sr);
  }

  dispose(): void {
    this.sync.dispose();
    this.mesh.dispose();
    this.world.removeRigidBody(this.body);
  }
}
