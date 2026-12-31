import type { AnimationFrame, CharacterAnimation, Facing } from '../types/data/index.ts'
import { pictureKey } from './mirrored-side.ts'

const OTHER_SIDE: Partial<Record<Facing, Facing>> = { left: 'right', right: 'left' }

/** The id of an animation for somebody who looks that way, and walks or stands. */
export type AnimationName = (facing: Facing, isWalking: boolean) => string

/**
 * The pictures `animations` have for somebody who looks `facing`, by the ids `nameOf` gives. Without
 * those of the walk the standing one does, and the first step for somebody who stands. A side nobody
 * drew is the other one in a mirror; `null` where that is missing, too.
 */
export function drawnSide(
  animations: readonly CharacterAnimation[],
  facing: Facing,
  isWalking: boolean,
  nameOf: AnimationName,
): readonly AnimationFrame[] | null {
  const own = framesFor(animations, facing, isWalking, nameOf)
  const other = OTHER_SIDE[facing]
  if (own || !other) return own
  const mirror = framesFor(animations, other, isWalking, nameOf)
  return mirror?.map((frame) => ({ ...frame, mirrored: !frame.mirrored })) ?? null
}

/** Whether somebody drew the steps: more than one picture that comes again and again. */
export const hasSteps = (frames: readonly AnimationFrame[]): boolean => new Set(frames.map(pictureKey)).size > 1

function framesFor(
  animations: readonly CharacterAnimation[],
  facing: Facing,
  isWalking: boolean,
  nameOf: AnimationName,
): readonly AnimationFrame[] | null {
  const of = (walks: boolean) => {
    const frames = animations.find(({ id }) => id === nameOf(facing, walks))?.frames
    return frames?.length ? frames : null
  }
  if (isWalking) return of(true) ?? of(false)?.slice(0, 1) ?? null
  return of(false) ?? of(true)?.slice(0, 1) ?? null
}
