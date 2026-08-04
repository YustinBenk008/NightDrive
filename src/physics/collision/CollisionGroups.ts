export const CollisionGroups = {
  NONE: 0,
  WORLD: 1 << 0,
  VEHICLE: 1 << 1,
  TRIGGER: 1 << 2,
  INTERACTION: 1 << 3,
} as const;

export type CollisionGroup = (typeof CollisionGroups)[keyof typeof CollisionGroups];

/**
 * Packs a member bit (what this collider IS) and a mask bit (which groups it
 * interacts with) into Rapier's 32-bit InteractionGroups value: high 16 bits
 * are the member groups, low 16 bits are the interaction mask.
 */
export function interactionGroups(member: CollisionGroup, mask: CollisionGroup): number {
  return ((member << 16) | mask) >>> 0;
}
