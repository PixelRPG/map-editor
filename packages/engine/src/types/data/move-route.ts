import { type Facing, isFacing } from './Facing.ts'

/** Longest walk one step may ask for, in tiles. */
export const MOVE_WALK_MAX_TILES = 20

/**
 * Longest a whole route may take, in ms of game time. A route is something
 * a scene waits for, so it has to be over at some point whatever was
 * authored; a single pause may not be longer than that either.
 */
export const MOVE_ROUTE_MAX_MS = 30_000

/** One step of a move route: walk some tiles, turn, or stand for a moment. */
export type MoveStep =
  | { kind: 'walk'; dir: Facing; tiles: number }
  | { kind: 'face'; dir: Facing }
  | { kind: 'pause'; ms: number }

/** Why `value` is not a valid {@link MoveStep}, or `null` when it is. */
export function moveStepError(value: unknown): string | null {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) return 'not an object'
  const step = value as Record<string, unknown>
  switch (step.kind) {
    case 'walk':
      if (!isFacing(step.dir)) return 'walk needs a direction'
      if (!isWholeBetween(step.tiles, 1, MOVE_WALK_MAX_TILES)) {
        return `walk tiles must be a whole number from 1 to ${MOVE_WALK_MAX_TILES}`
      }
      return null
    case 'face':
      return isFacing(step.dir) ? null : 'face needs a direction'
    case 'pause':
      return isWholeBetween(step.ms, 0, MOVE_ROUTE_MAX_MS)
        ? null
        : `pause ms must be a whole number from 0 to ${MOVE_ROUTE_MAX_MS}`
    default:
      return `unknown move step "${String(step.kind)}"`
  }
}

export function isMoveStep(value: unknown): value is MoveStep {
  return moveStepError(value) === null
}

/** Why `value` is not a list of valid steps, naming the first bad one, or `null` when it is. */
export function moveStepsError(value: unknown): string | null {
  if (!Array.isArray(value)) return 'steps must be a list'
  for (let i = 0; i < value.length; i++) {
    const error = moveStepError(value[i])
    if (error) return `step ${i}: ${error}`
  }
  return null
}

function isWholeBetween(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
}
