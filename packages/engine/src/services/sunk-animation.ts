import { type Animation, type Graphic, Sprite } from 'excalibur'

/** The most of a picture that can be under, so that a small one keeps its whole face out. */
const MAX_SUNK_SHARE = 0.3

/** A picture that stops at the waterline. */
export interface SunkAnimation {
  readonly animation: Animation
  /** Px that are gone from the lower edge: draw it half of this higher and the upper edge stays where it was. */
  readonly cutPx: number
}

/**
 * A copy of `animation` without its lowest `sunkPx`, in whole pixels and
 * never more than {@link MAX_SUNK_SHARE} of its height.
 *
 * Every frame is a clone: the sprites of a sheet belong to everyone who
 * wears it, and a cut in one of them would cut every person on the map.
 */
export function sunkAnimation(animation: Animation, sunkPx: number): SunkAnimation {
  const height = Math.max(0, ...animation.frames.map(({ graphic }) => graphic?.height ?? 0))
  const cutPx = Math.min(Math.round(sunkPx), Math.floor(height * MAX_SUNK_SHARE))
  const copy = animation.clone()
  copy.frames = animation.frames.map((frame) => ({
    ...frame,
    graphic: frame.graphic && withoutLowest(frame.graphic, cutPx),
  }))
  return { animation: copy, cutPx }
}

/** A copy of `graphic` without its lowest `cutPx`. */
export function withoutLowest(graphic: Graphic, cutPx: number): Graphic {
  const copy = graphic.clone()
  // A sprite's `height` is the size it is drawn at; without this the whole picture would be squeezed into what is left.
  if (copy instanceof Sprite) copy.sourceView.height *= 1 - cutPx / copy.height
  copy.height -= cutPx
  return copy
}
