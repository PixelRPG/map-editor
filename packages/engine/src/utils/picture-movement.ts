import { MOVING_SPEEDS, MOVING_WAYS, type Size, type StepPixels } from '@pixelrpg/drawing'
import type {
  DrawnMovement,
  OwnMovement,
  OwnMovementStep,
  PictureMovement,
  ReadyMovement,
  SpriteSetData,
} from '../types/data/index.ts'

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

/** The step that is the picture itself. It is always there, and always the first. */
export const PICTURE_STEP = 'picture'

/** So many steps of its own a picture can have, itself among them: as many as stand beside each other on a phone. */
export const MOST_OWN_STEPS = 8

/** Whether `value` is steps somebody drew on the picture. More than one can add are fine: two may each add one. */
export function isOwnMovement(value: unknown): value is OwnMovement {
  const { steps } = (value ?? {}) as Partial<OwnMovement>
  return (
    Array.isArray(steps) &&
    steps.length > 0 &&
    steps.length <= MOST_STEPS &&
    steps.every(isOwnStep) &&
    new Set(steps.map(({ id }) => id)).size === steps.length
  )
}

function isOwnStep(value: unknown): value is OwnMovementStep {
  const { id, duration } = (value ?? {}) as Partial<OwnMovementStep>
  return typeof id === 'string' && id !== '' && Number.isFinite(duration) && isStepPixels(value)
}

/** Whether `value` can be what is drawn in a step. */
export function isStepPixels(value: unknown): value is StepPixels {
  const { x = 0, y = 0, rows = [], colours = {} } = (value ?? {}) as Partial<StepPixels>
  return (
    typeof value === 'object' &&
    value !== null &&
    Number.isInteger(x) &&
    Number.isInteger(y) &&
    Array.isArray(rows) &&
    rows.every((row) => typeof row === 'string') &&
    typeof colours === 'object' &&
    colours !== null
  )
}

/** A house has a hundred. A friend's sheet says how large its tiles are, and a picture has up to 64 by 64 of them. */
const LONGEST_SIDE = 256

/** Whether a picture of this size can have steps that are worked out of it. */
export const isSmallEnough = ({ width, height }: Size): boolean =>
  [width, height].every((side) => Number.isInteger(side) && side > 0 && side <= LONGEST_SIDE)

/** Which steps there are, in which order and for how long, without what is drawn in them. */
export const withoutPixels = <T>(moves: T): T =>
  isOwnMovement(moves) ? { ...moves, steps: moves.steps.map(({ id, duration }) => ({ id, duration })) } : moves

/** How a tile of the sheet moves, `null` for one that stands still. */
export const movementOf = (sheet: SpriteSetData | undefined, spriteId: number): PictureMovement | null =>
  sheet?.sprites.find(({ id }) => id === spriteId)?.moves ?? null

/** How tiles of a sheet move, by their number; `null` for one that stands still. */
export type SheetMoves = Readonly<Record<string, PictureMovement | null>>

/** How all tiles of the sheet move. */
export const allMovesOf = (sheet: SpriteSetData | undefined): SheetMoves =>
  Object.fromEntries((sheet?.sprites ?? []).map(({ id, moves }) => [id, moves ?? null]))

/** The same for {@link withMoves}. */
export const tilesOfMoves = (moves: SheetMoves): ReadonlyMap<number, PictureMovement | null> =>
  new Map(Object.entries(moves).map(([id, one]) => [Number(id), one]))

/** The sheet with other movements for some of its tiles, by their number; `null` for one that stands still. */
export const withMoves = (
  sheet: SpriteSetData,
  moves: ReadonlyMap<number, PictureMovement | null | undefined>,
): SpriteSetData => ({
  ...sheet,
  sprites: sheet.sprites.map((sprite) => {
    if (!moves.has(sprite.id)) return sprite
    const { moves: _was, ...still } = sprite
    const next = moves.get(sprite.id)
    return next ? { ...still, moves: next } : still
  }),
})
