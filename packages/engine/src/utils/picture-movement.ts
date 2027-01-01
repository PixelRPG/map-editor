import { MOVING_SPEEDS, MOVING_WAYS } from '@pixelrpg/drawing'
import type { DrawnMovement, ReadyMovement } from '../types/data/index.ts'

/** A few do. A friend's file says how many there are, and each is compared with each. */
const MOST_STEPS = 64

/** Whether `value` is steps we can show. It may come out of any file, of a newer app, or from a friend. */
export function isDrawnMovement(value: unknown): value is DrawnMovement {
  const { frames } = (value ?? {}) as Partial<DrawnMovement>
  return (
    Array.isArray(frames) &&
    frames.length > 0 &&
    frames.length <= MOST_STEPS &&
    frames.every((frame) => Number.isInteger(frame?.spriteId) && Number.isFinite(frame?.duration))
  )
}

/** Whether `value` is a ready-made way we know. */
export function isReadyMovement(value: unknown): value is ReadyMovement {
  const { way, speed = 'usual' } = (value ?? {}) as Partial<ReadyMovement>
  return MOVING_WAYS.some((known) => known === way) && MOVING_SPEEDS.some((known) => known === speed)
}
