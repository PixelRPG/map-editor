import type { Graphic } from 'excalibur'
import type { FigureLayer } from '../components/figure-layers.component.ts'
import type { Facing } from '../types/data/index.ts'
import type { FigurePoints } from './figure-points.ts'
import { farEndOf } from './picture-axis.ts'
import { isInk, itemPixels, pictureOfPixels, type Pixels, shrunk } from './small-picture.ts'

/**
 * How large a thing in the hand is at most, in shares of the height of the figure. Item pictures fill
 * a tile and so does a child: in full, a can hides whoever holds it.
 */
const LARGEST = 0.7
/** So far inside its edge the hand has it, in px, so that no air is between the two. */
const INSIDE = 1

/** How one holds a thing, in px from the middle of its picture. */
export interface Grip {
  readonly x: number
  readonly y: number
  /** To which side of its picture it points, away from the body: -1 left, 1 right. */
  readonly points: -1 | 1
  /** The lower edge of what is drawn. */
  readonly bottom: number
}

/** The picture of an item as it is seen in a hand. */
export interface HeldPicture {
  readonly picture: Graphic
  readonly grip: Grip
}

/**
 * Where a thing is held: near the lower end of a long one, whose other end points to `farEnd` (`farEndOf`),
 * and at the top of any other, as a can by its handle, on the side it does not point to: held by its middle,
 * most of a can would be behind who holds it. `null` where nothing is drawn.
 */
export function gripOf({ words, width, height }: Pixels, farEnd: number | null): Grip | null {
  const ink: { x: number; y: number }[] = []
  words.forEach((word, i) => {
    if (isInk(word)) ink.push({ x: (i % width) + 0.5 - width / 2, y: Math.floor(i / width) + 0.5 - height / 2 })
  })
  if (ink.length === 0) return null
  const [left, right] = [Math.min(...ink.map(({ x }) => x)), Math.max(...ink.map(({ x }) => x))]
  const [top, low] = [Math.min(...ink.map(({ y }) => y)), Math.max(...ink.map(({ y }) => y))]
  const bottom = low + 0.5
  if (farEnd === null) {
    // Most of it is on the other side of what sticks out, a spout or a handle.
    const points = sideOf((left + right) / 2 - ink.reduce((sum, { x }) => sum + x, 0) / ink.length)
    return { x: points > 0 ? left : right, y: top, points, bottom }
  }
  const [alongX, alongY] = [Math.cos(farEnd), Math.sin(farEnd)]
  const near = ink.reduce((a, b) => (b.x * alongX + b.y * alongY < a.x * alongX + a.y * alongY ? b : a))
  return { x: near.x + alongX, y: near.y + alongY, points: sideOf(alongX), bottom }
}

/** Something as good as in the middle points to the right, whatever a rounding makes of it. */
const sideOf = (value: number): -1 | 1 => (value < -0.01 ? -1 : 1)

/** `item` made small enough for the hand of somebody `figureHeight` px high; `null` where nobody can look into the picture. */
export function heldPicture(item: Graphic, figureHeight: number): HeldPicture | null {
  const seen = itemPixels(item)
  if (!seen) return null
  const { pixels, area, ink } = seen
  const scale = Math.min(1, (LARGEST * figureHeight) / Math.max(ink.width, ink.height))
  const evenOf = (px: number) => 2 * Math.max(1, Math.round(px / 2))
  const small = shrunk(pixels, area, evenOf(area.width * scale), evenOf(area.height * scale))
  const grip = gripOf(small, farEndOf(item))
  const picture = grip && pictureOfPixels(small)
  return grip && picture && { picture, grip }
}

/**
 * Where a held thing is drawn on somebody who looks to `facing`: behind them, or it lies on a face,
 * pointing away from the body, and never lower than their feet.
 */
export function heldLayer(
  { picture, grip }: HeldPicture,
  facing: Facing,
  { hand, feet }: Pick<FigurePoints, 'hand' | 'feet'>,
): FigureLayer {
  const outward = facing === 'right' || facing === 'up' ? 1 : -1
  // Whole px, or a rounding later moves it outward on one side and inward on the other.
  const away = Math.ceil(-grip.points * grip.x) - INSIDE
  return {
    picture,
    at: 'hand',
    x: outward * away,
    y: Math.min(-grip.y, feet.y - hand.y - grip.bottom),
    isMirrored: grip.points !== outward,
    isBehind: true,
  }
}
