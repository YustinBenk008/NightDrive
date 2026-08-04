import RAPIER from '@dimforge/rapier3d-compat';
import type { PhysicsConfig } from '@/config/physicsConfig';
import type { IDisposable } from '@/rendering/lifecycle/DisposableStore';

export class PhysicsWorld implements IDisposable {
  private readonly world: RAPIER.World;
  private readonly rapier: typeof RAPIER;

  constructor(rapier: typeof RAPIER, world: RAPIER.World) {
    this.rapier = rapier;
    this.world = world;
  }

  static create(rapier: typeof RAPIER, config: PhysicsConfig): PhysicsWorld {
    const gravity = new rapier.Vector3(config.gravity.x, config.gravity.y, config.gravity.z);
    const world = new rapier.World(gravity);
    world.timestep = config.fixedTimestep;
    return new PhysicsWorld(rapier, world);
  }

  getRaw(): RAPIER.World {
    return this.world;
  }

  getRapier(): typeof RAPIER {
    return this.rapier;
  }

  step(): void {
    this.world.step();
  }

  dispose(): void {
    this.world.free();
  }
}
