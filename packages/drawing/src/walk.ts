import { type Area, CLEAR, clearDrawing, type Drawing, type Place, sizeOf } from './drawing.ts'
import { DrawingError, DrawingProblem } from './drawing.error.ts'
import { cutOut, withBlock, withPicture } from './edits.ts'
import { mirrored } from './turns.ts'

/** Which way a figure looks, in the order their pictures have on a sheet. */
export const WAYS = ['up', 'down', 'left', 'right'] as const
export type Way = (typeof WAYS)[number]

/** So many pictures belong to each way: standing, one foot, the other foot. */
export const STEPS = 3

/** A figure standing still. Without `right` it is `left`, mirrored. */
export interface StandingPictures {
  readonly up: Drawing
  readonly down: Drawing
  readonly left: Drawing
  readonly right?: Drawing
}

/**
 * All twelve pictures of a walking figure in one row, made from the standing
 * ones, as a draft to touch up. `legs` says how many rows from the ground up are
 * legs: 1 for a figure that has only feet.
 */
export function walkSheet(standing: StandingPictures, legs = 1): Drawing {
  const left = walkingPictures(standing.left, 'left', legs)
  const right = standing.right ? walkingPictures(standing.right, 'right', legs) : left.map((step) => mirrored(step))
  const all = [
    ...walkingPictures(standing.up, 'up', legs),
    ...walkingPictures(standing.down, 'down', legs),
    ...left,
    ...right,
  ]
  const { width, height } = sizeOf(standing.down)
  const sheet = clearDrawing({ width: width * all.length, height }, standing.down.colours)
  return all.reduce((onto, step, i) => withPicture(onto, { row: 0, column: i * width }, step), sheet)
}

/**
 * A standing figure and its two steps. At each step the body goes up by one
 * pixel, or the feet seem to slide. Seen from the front or behind one foot stays
 * on the ground while the other hangs with the body; from the side the legs go
 * apart and then together.
 */
export function walkingPictures(standing: Drawing, way: Way, legs = 1): [Drawing, Drawing, Drawing] {
  const legArea = legAreaOf(standing, legs)
  const { row, column, width } = legArea
  // Feet of one pixel are both feet: it hops.
  const half = Math.max(1, Math.floor(width / 2))
  const other = Math.max(1, width - half)
  const [first, second] = [
    { ...legArea, width: half },
    { ...legArea, column: column + width - other, width: other },
  ].map((area) => ({ area, leg: cutOut(standing, area) }))
  const lifted = liftedBody(standing, row)
  const isFromTheSide = way === 'left' || way === 'right'
  if (isFromTheSide && legs > 1) {
    const both = (by: number) => stretched(stretched(lifted, second, by), first, -by)
    return [standing, both(1), both(-1)]
  }
  const onFoot = (foot: Leg, hanging: Leg) => {
    const { area, leg } = hanging
    // Of a leg that is only a foot nothing is seen once it is up.
    const withHanging = legs > 1 ? put(lifted, { row: area.row - 1, column: area.column }, leg) : lifted
    return stretched(withHanging, foot, 0)
  }
  return [standing, onFoot(first, second), onFoot(second, first)]
}

/**
 * The same for a figure that may begin in row 0, as people draw them. It gets a
 * spare row above for the walk, so a step loses the top row instead of being refused.
 */
export function walkingPicturesCut(standing: Drawing, way: Way, legs = 1): [Drawing, Drawing, Drawing] {
  const spare = CLEAR.repeat(sizeOf(standing).width)
  const [, first, second] = walkingPictures({ ...standing, rows: [spare, ...standing.rows] }, way, legs)
  const withoutSpare = (step: Drawing): Drawing => ({ ...step, rows: step.rows.slice(1) })
  return [standing, withoutSpare(first), withoutSpare(second)]
}

interface Leg {
  readonly area: Area
  readonly leg: Drawing
}

/** The part of the picture its legs are in, as wide as they are drawn. */
function legAreaOf(standing: Drawing, legs: number): Area {
  const { rows } = standing
  const drawn = rows.map((row) => row !== CLEAR.repeat(row.length))
  const [top, ground] = [drawn.indexOf(true), drawn.lastIndexOf(true)]
  if (top < 0) throw new DrawingError(DrawingProblem.Walk, 'Nothing is drawn, so nothing can walk.')
  if (top === 0) {
    const why = 'it goes up by one pixel at each step'
    throw new DrawingError(DrawingProblem.Walk, `The figure begins in row 0. Leave that row free: ${why}.`)
  }
  if (!Number.isInteger(legs) || legs < 1 || legs > ground - top) {
    const most = `The figure is ${ground - top + 1} rows high`
    throw new DrawingError(DrawingProblem.Walk, `${most}: its legs can be 1 to ${ground - top} of them, not ${legs}.`)
  }
  const legRows = rows.slice(ground - legs + 1, ground + 1)
  const columns = legRows.flatMap((row) => [...row].flatMap((letter, x) => (letter === CLEAR ? [] : [x])))
  const [from, to] = [Math.min(...columns), Math.max(...columns)]
  return { row: ground - legs + 1, column: from, width: to - from + 1, height: legs }
}

/** The figure without its legs, one row higher. */
function liftedBody(standing: Drawing, legRow: number): Drawing {
  const { width } = sizeOf(standing)
  const nothing = CLEAR.repeat(width)
  return { ...standing, rows: standing.rows.map((_, y) => (y < legRow - 1 ? standing.rows[y + 1] : nothing)) }
}

/** A leg that stays on the ground and reaches up to the lifted body, moved to the right by `by`. */
function stretched(onto: Drawing, { area, leg }: Leg, by: number): Drawing {
  const long = { ...leg, rows: [leg.rows[0], ...leg.rows] }
  return put(onto, { row: area.row - 1, column: area.column + by }, long)
}

const put = (onto: Drawing, place: Place, part: Drawing) => withBlock(onto, place, part.rows, 'keeps')
