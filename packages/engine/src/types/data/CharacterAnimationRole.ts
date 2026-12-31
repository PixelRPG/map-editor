/**
 * Eight cardinal animation roles every playable character must
 * provide. Other animations (custom — `sword-swing`, `wave`, etc.)
 * live alongside these but are addressed by their user-chosen id
 * rather than a role.
 *
 * Naming convention: `<state>-<direction>`, lowercase, hyphenated.
 * Used as the keying type for {@link PlayerActorComponent}'s
 * `animationsByRole` map and as the canonical animation ids in
 * `CharacterDefinition.animations` for required roles — the role
 * IS the id (no separate `role` field), which keeps the schema
 * one-key-per-thing.
 */
export type CharacterAnimationRole =
  | 'idle-up'
  | 'idle-down'
  | 'idle-left'
  | 'idle-right'
  | 'walk-up'
  | 'walk-down'
  | 'walk-left'
  | 'walk-right'

/**
 * What a figure looks like with a thing over its head. All of them are optional: without any, the
 * figure keeps the pictures above. A side that is not drawn is the other one in a mirror, as with clothes.
 */
export type CarryAnimationId = `carry-${Direction}` | `carry-walk-${Direction}`
type Direction = 'up' | 'down' | 'left' | 'right'

export const REQUIRED_ROLES: readonly CharacterAnimationRole[] = [
  'idle-up',
  'idle-down',
  'idle-left',
  'idle-right',
  'walk-up',
  'walk-down',
  'walk-left',
  'walk-right',
] as const

/** All {@link CarryAnimationId}s, standing first. */
export const CARRY_ANIMATIONS: readonly CarryAnimationId[] = [
  'carry-up',
  'carry-down',
  'carry-left',
  'carry-right',
  'carry-walk-up',
  'carry-walk-down',
  'carry-walk-left',
  'carry-walk-right',
] as const

/** Every animation the game shows by itself. Any other one is shown only where somebody asks for it. */
export const SHOWN_ANIMATIONS: readonly string[] = [...REQUIRED_ROLES, ...CARRY_ANIMATIONS]
