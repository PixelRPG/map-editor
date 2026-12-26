// Which animations the "Animation" row offers. GTK- and gettext-free so it can be specced.

import type { AnimationFrame } from '@pixelrpg/engine'

/** One animation of a set; structurally what `SpriteSetData` holds in both of its lists. */
export interface NamedAnimation {
  readonly id: string
  readonly frames: readonly AnimationFrame[]
}

/** The fields of a sprite set this reads. */
export interface AnimatedSet {
  readonly animations?: readonly NamedAnimation[]
  readonly characterAnimations?: readonly NamedAnimation[]
}

/** Every animation of the set that shows something, once; of two with one id the one the engine plays. */
export function animationsOf(set: AnimatedSet | null | undefined): readonly NamedAnimation[] {
  const all = [...(set?.animations ?? []), ...(set?.characterAnimations ?? [])]
  const isFirst = ({ id }: NamedAnimation, at: number) => all.findIndex((other) => other.id === id) === at
  return all.filter((animation, at) => animation.frames.length > 0 && isFirst(animation, at))
}

/** What the row lists: `''` for a picture that stands still, and last a stored id the set does not have. */
export function animationChoices(animations: readonly NamedAnimation[], stored: string): readonly string[] {
  const ids = animations.map(({ id }) => id)
  return ['', ...ids, ...(stored && !ids.includes(stored) ? [stored] : [])]
}

/** Pictures without an animation leave nothing to ask, unless an older game named one. */
export const asksForAnimation = (animations: readonly NamedAnimation[], stored: string): boolean =>
  animations.length > 0 || stored !== ''
