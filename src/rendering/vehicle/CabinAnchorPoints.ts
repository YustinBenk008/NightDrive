import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Quaternion } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { CabinConfig } from '@/config/cabinConfig';

/** Union of all 16 cabin anchor node names. */
export type CabinAnchorName =
  | 'driverCamera'
  | 'steeringWheel'
  | 'speedometer'
  | 'tachometer'
  | 'radio'
  | 'digitalClock'
  | 'centerMirror'
  | 'leftMirror'
  | 'rightMirror'
  | 'note'
  | 'map'
  | 'dogFigurine'
  | 'gearLever'
  | 'handbrake'
  | 'passengerSeat'
  | 'rearSeats';

/** All 16 anchor names as a runtime array (matches CabinAnchorName union). */
const ANCHOR_NAMES: readonly CabinAnchorName[] = [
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

/** Quaternion scratch used to read config rotation quaternions. */
const _rot = new Quaternion();

/**
 * Creates one {@link TransformNode} per anchor from the cabin config,
 * each positioned and rotated locally relative to the given root node.
 *
 * All 16 anchors are created even if not yet consumed by visuals —
 * downstream systems (instruments, Task 8) look them up by name.
 */
export class CabinAnchorRegistry {
  private readonly nodes: Map<CabinAnchorName, TransformNode>;
  private readonly _root: TransformNode;

  constructor(scene: Scene, config: CabinConfig) {
    this.nodes = new Map();
    this._root = new TransformNode('cabinRoot', scene);

    for (const name of ANCHOR_NAMES) {
      const anchor = config.anchors[name]!;
      const node = new TransformNode(`anchor_${name}`, scene);
      node.parent = this._root;
      node.position.set(anchor.position.x, anchor.position.y, anchor.position.z);
      _rot.set(anchor.rotation.x, anchor.rotation.y, anchor.rotation.z, anchor.rotation.w);
      node.rotationQuaternion = _rot.clone();
      this.nodes.set(name, node);
    }
  }

  /** Returns the TransformNode for the given anchor name. */
  get(name: CabinAnchorName): TransformNode {
    return this.nodes.get(name)!;
  }

  /** The shared root node that parents all anchor nodes. */
  get root(): TransformNode {
    return this._root;
  }
}
