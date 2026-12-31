import { type Actor, Animation, type Entity, type Graphic, GraphicsComponent, Sprite } from 'excalibur'
import { FigureComponent } from '../components/figure.component.ts'
import { PlayerActorComponent } from '../components/player-actor.component.ts'
import type { Facing, SheetPoints } from '../types/data/index.ts'
import { roleFromState } from '../utils/player-input.ts'
import { FAINT, inkIn, inkOf } from './picture-ink.ts'
import { areaOf, insideOf } from './placed-picture.ts'
import { withSetPoints } from './set-points.ts'
import { pixelsOf, type SheetPixels } from './sheet-pixels.ts'
import type { UiRect } from './ui-anchor.ts'

export interface Point {
  readonly x: number
  readonly y: number
}

/** Where something is fixed to a figure. */
export interface FigurePoints {
  /** The top of the head, in its middle. */
  readonly head: Point
  readonly hand: Point
  /** The lowest sole, in the middle of the head. */
  readonly feet: Point
  /** How wide the head is, hair and all. */
  readonly headWidth: number
  /** The figure looks away from the viewer, so what it holds is behind it. */
  readonly isHandBehind: boolean
}

/** So far down the figure its hand is: about as high as two heads, and the arms hang. */
const HAND_DOWN = 0.75

const known = new WeakMap<object, Map<string, FigurePoints>>()

/**
 * The points of somebody who stands in `area` of a sheet, in its pixels. It asks the picture and no
 * convention, for an imported sheet keeps none. The hand is the right one, or the one in front of
 * somebody seen from the side. `null` where nothing is drawn.
 */
export function pointsOf(
  pixels: Pick<SheetPixels, 'words' | 'width'>,
  area: UiRect,
  facing: Facing,
  isFlipped = false,
): FigurePoints | null {
  const ink = inkIn(pixels, area)
  if (ink.width === 0) return null
  const [left, top] = [ink.x * area.width, ink.y * area.height]
  const [width, height] = [ink.width * area.width, ink.height * area.height]
  const y = Math.floor(top + height * HAND_DOWN)
  const isOnTheRight = facing === 'right' || facing === 'up'
  // In a mirror the right edge is drawn on the left.
  const x = edgeAt(pixels, area, y, isOnTheRight !== isFlipped) ?? (isOnTheRight !== isFlipped ? left + width : left)
  // The upper half is the head: feet, a tail and what is in a hand do not count.
  const head = inkIn(pixels, { ...area, y: area.y + top, height: Math.ceil(height / 2) })
  const across = (at: number) => (isFlipped ? area.width - at : at)
  const middle = across((head.x + head.width / 2) * area.width)
  return {
    head: { x: middle, y: top },
    hand: { x: across(x), y: y + 0.5 },
    feet: { x: middle, y: top + height },
    headWidth: head.width * area.width,
    isHandBehind: facing === 'up',
  }
}

/** Where what is drawn in row `y` of `area` ends on that side; `null` in an empty row. */
function edgeAt(
  { words, width }: Pick<SheetPixels, 'words' | 'width'>,
  area: UiRect,
  y: number,
  isRight: boolean,
): number | null {
  for (let i = 0; i < area.width; i++) {
    const x = isRight ? area.width - 1 - i : i
    if (words[(area.y + y) * width + area.x + x] >>> 24 > FAINT) return isRight ? x + 1 : x
  }
  return null
}

/**
 * The points of `actor` in the picture it shows now, in px from its middle. They come from how it
 * stands and move with its head in each step; what somebody put right on the sheet counts before the
 * guess. The middle of the picture for all of them where nobody can look into it. `facing`: as if it
 * looked that way.
 */
export function figurePoints(actor: Actor, facing: Facing = shownFacing(actor)): FigurePoints {
  const current = insideOf(actor)
  const stands = standing(actor, facing) ?? current
  const picture = stands instanceof Animation ? stands.frames[0]?.graphic : stands
  const guess = picture instanceof Sprite ? pointsOfSprite(picture, facing) : null
  if (!current || !guess) return { ...NOWHERE, isHandBehind: facing === 'up' }
  const { sourceView, flipHorizontal: isMirrored } = picture as Sprite
  const { width } = sourceView
  const points = withSetPoints(guess, pointsPutRight(actor), { facing, width, isMirrored })
  const area = areaOf(actor)
  const px = area.width / width
  const top = area.y + inkOf(current).y * area.height
  // The highest thing drawn goes up and down with the steps, also where the head was put somewhere else.
  const from = ({ x, y }: Point): Point => ({ x: area.x + x * px, y: top + (y - guess.head.y) * px })
  return {
    head: from(points.head),
    hand: from(points.hand),
    feet: from(points.feet),
    headWidth: points.headWidth * px,
    isHandBehind: points.isHandBehind,
  }
}

/** The way `actor` looks, also before they first turned. From the front for a picture that is of no side. */
export function shownFacing(actor: Actor): Facing {
  const { facing, sheet } = actor.get(FigureComponent) ?? {}
  return actor.get(PlayerActorComponent)?.facing ?? facing ?? sheet?.authoredFacing ?? 'down'
}

const pointsPutRight = (actor: Actor): SheetPoints | null | undefined =>
  actor.get(PlayerActorComponent)?.points ?? actor.get(FigureComponent)?.sheet?.points

const MIDDLE: Point = { x: 0, y: 0 }
const NOWHERE = { head: MIDDLE, hand: MIDDLE, feet: MIDDLE, headWidth: 0 }

/** How `actor` stands when it looks that way; `undefined` for one that has no such picture, or shows one of its own like somebody asleep. */
export function standing(actor: Actor, facing: Facing): Graphic | undefined {
  const role = roleFromState(facing, false)
  const hero = actor.get(PlayerActorComponent)
  if (hero) return hero.animationsByRole[role]
  return isPosed(actor) ? undefined : actor.get(FigureComponent)?.pictures?.byRole[role]
}

/** Whether `actor` shows the picture the author gave it, and that one is none of those it walks with. */
export function isPosed(actor: Entity): boolean {
  const { pictures, moving, sunk } = actor.get(FigureComponent) ?? {}
  if (!pictures?.hasPose || moving) return false
  const current = actor.get(GraphicsComponent)?.current
  return current === pictures.authored || current === sunk?.get(pictures.authored)?.animation
}

function pointsOfSprite({ image, sourceView, flipHorizontal }: Sprite, facing: Facing): FigurePoints | null {
  if (!image.isLoaded) return null
  const { x, y, width, height } = sourceView
  const ofImage = known.get(image.image) ?? new Map<string, FigurePoints>()
  known.set(image.image, ofImage)
  const key = `${x},${y},${width},${height},${facing},${flipHorizontal}`
  const seen = ofImage.get(key)
  if (seen) return seen
  const pixels = pixelsOf(image.image)
  const points = pixels && pointsOf(pixels, { x, y, width, height }, facing, flipHorizontal)
  if (points) ofImage.set(key, points)
  return points
}
