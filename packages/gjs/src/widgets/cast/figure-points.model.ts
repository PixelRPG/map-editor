import { type CharacterAnimation, type Facing, type Point, type SheetPoint, wornFrame } from '@pixelrpg/engine'

const MIRROR_OF: Partial<Record<Facing, Facing>> = { left: 'right', right: 'left' }
const SIDES: readonly Facing[] = ['down', 'left', 'right', 'up']

/** A side somebody drew: which picture shows it, and whether it is that one turned round. */
export interface DrawnSide {
  readonly facing: Facing
  readonly spriteId: number
  readonly isMirrored: boolean
}

/** The sides of a figure one has to look at: not the one that is the other in a mirror, for what holds there holds here. */
export function drawnSides(animations: readonly CharacterAnimation[]): DrawnSide[] {
  const sides = SIDES.flatMap((facing) => {
    const frame = wornFrame(animations, facing)
    return frame ? [{ facing, spriteId: frame.spriteId, isMirrored: frame.mirrored === true }] : []
  })
  const isDrawn = (facing: Facing | undefined) => sides.some((side) => side.facing === facing && !side.isMirrored)
  return sides.filter(({ facing, isMirrored }) => !(isMirrored && isDrawn(MIRROR_OF[facing])))
}

/** How large a picture is, in its own px. */
export interface PictureSize {
  readonly width: number
  readonly height: number
}

/**
 * `at`, in px from the upper left, as a place for the sheet. It keeps to the same half pixel as the `guess`,
 * so that a thing in the hand never sits between two pixels, and stays inside the picture.
 */
export function placeAt(at: Point, guess: Point, { width, height }: PictureSize): SheetPoint {
  const near = (value: number, like: number, most: number) => {
    const part = like - Math.floor(like)
    return Math.max(part, Math.min(Math.floor(most - part) + part, Math.round(value - part) + part))
  }
  return { x: near(at.x, guess.x, width) - width / 2, y: near(at.y, guess.y, height) }
}
