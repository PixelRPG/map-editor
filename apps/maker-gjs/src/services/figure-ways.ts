import { type Along, alongBetween, changeBetween, type Picture } from '@pixelrpg/drawing'
import type { AnimationFrame, CharacterAnimation, SpriteSetData } from '@pixelrpg/engine'

import { LARGEST_DRAWING } from './drawing-sizes.ts'

/** Where a figure looks on one picture. `Side` is left and right in one, `Right` a right that is no mirrored left. */
export enum FigureSide {
  Front = 'front',
  Side = 'side',
  Left = 'left',
  Right = 'right',
  Back = 'back',
}

/** One picture of a figure that can be drawn on, and the others a stroke on it goes along into. */
export interface FigurePicture {
  readonly spriteId: number
  readonly along: readonly { readonly spriteId: number; readonly how: Along }[]
}

/** All pictures of one side: standing first, then the steps. */
export interface FigureWay {
  readonly side: FigureSide
  readonly pictures: readonly FigurePicture[]
  /** How it walks there, with every step the game shows; empty for one that only stands. */
  readonly walk: readonly FigureFrame[]
}

export type FigureFrame = Pick<AnimationFrame, 'spriteId' | 'mirrored' | 'duration'>

type Facing = 'down' | 'left' | 'right' | 'up'
type Frame = Pick<AnimationFrame, 'spriteId' | 'mirrored'>

/** One picture is standing, and two are steps: more do not fit beside each other on a phone. */
const MOST_STEPS = 2
const OTHER_SIDE: Partial<Record<Facing, Facing>> = { left: 'right', right: 'left' }

/** Whether the figure on this sheet can be drawn on, all of its pictures together. */
export function canDrawFigure(data: SpriteSetData | null | undefined): boolean {
  return (
    data?.kind === 'character' &&
    Math.max(data.spriteWidth, data.spriteHeight) <= LARGEST_DRAWING &&
    (['down', 'left', 'right', 'up'] as const).some((facing) => standingOf(data.characterAnimations ?? [], facing))
  )
}

/**
 * The pictures of a figure as somebody draws them: from the front, the side and
 * the back, each standing and in its steps. The other side is drawn along in a
 * mirror, and stands for itself only where it is another picture. `read` gives
 * a picture as it is now.
 */
export function figureWays(
  animations: readonly CharacterAnimation[],
  read: (spriteId: number) => Picture | null,
): FigureWay[] {
  const taken = new Set<number>()
  const wayOf = (side: FigureSide, facing: Facing): FigureWay[] => {
    const standing = standingOf(animations, facing)
    if (!standing || taken.has(standing.spriteId) || !read(standing.spriteId)) return []
    taken.add(standing.spriteId)
    const steps: number[] = []
    for (const { spriteId } of framesOf(animations, `walk-${facing}`)) {
      if (steps.length === MOST_STEPS || taken.has(spriteId) || !read(spriteId)) continue
      taken.add(spriteId)
      steps.push(spriteId)
    }
    const stand = { spriteId: standing.spriteId, along: found(standing, allBut(animations, facing, standing), read) }
    const walk = framesOf(animations, `walk-${facing}`).filter(({ spriteId }) => read(spriteId))
    const pictures = [stand, ...steps.map((id) => stepOf(animations, facing, id, read))]
    return [{ side, pictures, walk: walk.length > 1 ? walk : [] }]
  }
  const side = sideFacing(animations)
  const isOwnRight = side === 'left' && !isMirror(animations, read)
  return [
    ...wayOf(FigureSide.Front, 'down'),
    ...wayOf(isOwnRight ? FigureSide.Left : FigureSide.Side, side),
    ...(isOwnRight ? wayOf(FigureSide.Right, 'right') : []),
    ...wayOf(FigureSide.Back, 'up'),
  ]
}

const framesOf = (animations: readonly CharacterAnimation[], role: string): readonly FigureFrame[] =>
  animations.find(({ id }) => id === role)?.frames ?? []

const standingOf = (animations: readonly CharacterAnimation[], facing: Facing): Frame | undefined =>
  framesOf(animations, `idle-${facing}`)[0] ?? framesOf(animations, `walk-${facing}`)[0]

/** The side that has the picture itself, where the other one only turns it round. */
function sideFacing(animations: readonly CharacterAnimation[]): Facing {
  const [left, right] = [standingOf(animations, 'left'), standingOf(animations, 'right')]
  return !left || (left.mirrored && right && !right.mirrored) ? 'right' : 'left'
}

/** Whether every picture to the right is the one to the left in a mirror. */
function isMirror(animations: readonly CharacterAnimation[], read: (id: number) => Picture | null): boolean {
  return ['idle', 'walk'].every((kind) => {
    const right = framesOf(animations, `${kind}-right`)
    return framesOf(animations, `${kind}-left`).every((frame, at) => {
      const other = right[at]
      if (!other) return true
      const [one, two] = [read(frame.spriteId), read(other.spriteId)]
      if (!one || !two || !!frame.mirrored !== !!other.mirrored) return frame.spriteId === other.spriteId
      return changeBetween(turned(one), two).cells.length === 0
    })
  })
}

interface Follower extends Frame {
  /** It looks to the other side. */
  readonly isOther: boolean
}

/** Everything the figure does while it looks there, or to the other side. */
function allBut(animations: readonly CharacterAnimation[], facing: Facing, { spriteId }: Frame): Follower[] {
  const toThere = (way: Facing | undefined, isOther: boolean) =>
    animations
      .filter(({ id }) => way && id.endsWith(`-${way}`))
      .flatMap(({ frames }) => frames.map((frame) => ({ ...frame, isOther })))
  const all = [...toThere(facing, false), ...toThere(OTHER_SIDE[facing], true)]
  return all.filter((frame, at) => {
    return frame.spriteId !== spriteId && all.findIndex((other) => other.spriteId === frame.spriteId) === at
  })
}

/** A step stays by itself; only the same step of the other side goes along. */
function stepOf(
  animations: readonly CharacterAnimation[],
  facing: Facing,
  spriteId: number,
  read: (id: number) => Picture | null,
): FigurePicture {
  const own = framesOf(animations, `walk-${facing}`)
  const at = own.findIndex((frame) => frame.spriteId === spriteId)
  const other = OTHER_SIDE[facing] && framesOf(animations, `walk-${OTHER_SIDE[facing]}`)[at]
  const others = other && other.spriteId !== spriteId ? [{ ...other, isOther: true }] : []
  return { spriteId, along: found(own[at], others, read) }
}

function found(from: Frame, others: readonly Follower[], read: (id: number) => Picture | null): FigurePicture['along'] {
  const picture = read(from.spriteId)
  if (!picture) return []
  return others.flatMap(({ spriteId, mirrored, isOther }) => {
    const other = read(spriteId)
    const isTurned = (!!mirrored !== !!from.mirrored) !== isOther
    const how = other && alongBetween(picture, other, isTurned)
    return how ? [{ spriteId, how }] : []
  })
}

function turned({ data, width, height, stride = width * 4 }: Picture): Picture {
  const copy = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = y * stride + (width - 1 - x) * 4
      copy.set(data.subarray(from, from + 4), (y * width + x) * 4)
    }
  }
  return { data: copy, width, height }
}
