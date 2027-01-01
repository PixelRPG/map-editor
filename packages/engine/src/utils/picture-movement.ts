import type { PictureMovement } from '../types/data/index.ts'

/** A few do. A friend's file says how many there are, and each is compared with each. */
const MOST_STEPS = 64

/** Whether `value` is a movement we can show. It may come out of any file, of a newer app, or from a friend. */
export function isPictureMovement(value: unknown): value is PictureMovement {
  const { frames } = (value ?? {}) as Partial<PictureMovement>
  return (
    Array.isArray(frames) &&
    frames.length > 0 &&
    frames.length <= MOST_STEPS &&
    frames.every((frame) => Number.isInteger(frame?.spriteId) && Number.isFinite(frame?.duration))
  )
}
