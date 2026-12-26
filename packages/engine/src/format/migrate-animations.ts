import type { AnimationFrame, SpriteSetData } from '../types/data/index.ts'

/** What a movement without a time of its own took for each picture. */
const OLD_DURATION_MS = 200

interface Movement {
  frames: AnimationFrame[]
}

type OldMovement = { frames: readonly (number | AnimationFrame)[]; durationMs?: number }

/** A movement was a list of picture numbers with one time for all; now each picture has its own. */
export function migrateAnimationFrames<T extends Movement>(movement: T): T {
  const { frames, durationMs, ...rest } = movement as T & OldMovement
  if (!Array.isArray(frames) || !frames.some((frame) => typeof frame === 'number')) return movement
  const duration = durationMs ?? OLD_DURATION_MS
  return {
    ...rest,
    frames: frames.map((frame) => (typeof frame === 'number' ? { spriteId: frame, duration } : frame)),
  } as unknown as T
}

/** Bring the movements of a freshly parsed sheet up to the current shape, in place. */
export function migrateSheetAnimations(data: SpriteSetData): SpriteSetData {
  if (Array.isArray(data?.characterAnimations)) {
    data.characterAnimations = data.characterAnimations.map(migrateAnimationFrames)
  }
  return data
}
