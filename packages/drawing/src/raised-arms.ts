import { lightnessOf } from './colour.ts'
import { CLEAR, type Drawing, sizeOf } from './drawing.ts'
import { DrawingError, DrawingProblem } from './drawing.error.ts'
import { inOneLegend } from './edits.ts'

/** A figure standing as it usually does, and the pictures its own walk has besides. */
export interface OwnWalk {
  readonly standing: Drawing
  readonly steps: readonly Drawing[]
}

/** The body of a figure goes up and down, or leans, by so many pixels from one step to the next. */
const SHIFTS = [0, -1, 1, -2, 2].flatMap((down) => [0, -1, 1].map((right) => ({ down, right })))
type Shift = (typeof SHIFTS)[number]

/**
 * The steps of a walk for `standing` drawn anew from the hips up, as with the
 * arms raised: its upper part on the legs the figure walks on already, up and
 * down with them. `legs` says how many rows from the ground up are legs; without
 * it they begin below the lowest row that is another one now.
 */
export function onOwnLegs(standing: Drawing, walk: OwnWalk, legs?: number): Drawing[] {
  const [raised, usual, ...steps] = inOneLegend([standing, walk.standing, ...walk.steps])
  const { width, height } = sizeOf(usual)
  const other = [raised, ...steps].map(sizeOf).find((size) => size.width !== width || size.height !== height)
  if (other) {
    const sizes = `${other.width}x${other.height} and ${width}x${height}`
    throw new DrawingError(DrawingProblem.Size, `The pictures are not of one size: ${sizes}.`)
  }
  const arms = loweredArms(raised, usual)
  const hips = legs === undefined ? lastOtherRow(raised, usual) + 1 : groundOf(usual) + 1 - legs
  return steps.map((step) => {
    const { down, right } = bodyShift(usual, step, hips)
    checkRoom(raised, down)
    const below = withoutArms(step, arms)
    const rows = below.map((row, y) =>
      y < hips + down ? moved(raised.rows[y - down] ?? CLEAR.repeat(width), right) : row,
    )
    return { ...raised, rows }
  })
}

function lastOtherRow(one: Drawing, other: Drawing): number {
  return one.rows.findLastIndex((row, y) => row !== other.rows[y])
}

const groundOf = ({ rows }: Drawing) => rows.findLastIndex((row) => row !== CLEAR.repeat(row.length))

/** Where the part above row `hips` is in `step`: there it looks most like it does while the figure stands. */
function bodyShift(standing: Drawing, step: Drawing, hips: number): Shift {
  const unlike = ({ down, right }: Shift) =>
    standing.rows.slice(0, hips).reduce((sum, row, y) => {
      const there = step.rows[y + down] ?? CLEAR.repeat(row.length)
      return sum + [...moved(row, right)].filter((letter, x) => letter !== there[x]).length
    }, 0)
  return SHIFTS.reduce((best, shift) => (unlike(shift) < unlike(best) ? shift : best))
}

function checkRoom({ rows }: Drawing, down: number): void {
  const top = rows.findIndex((row) => row !== CLEAR.repeat(row.length))
  if (top + down >= 0) return
  const why = `the body goes up by ${-down} at a step`
  throw new DrawingError(DrawingProblem.Walk, `The figure begins in row ${top}. Leave ${-down} free above it: ${why}.`)
}

function moved(row: string, right: number): string {
  if (right === 0) return row
  const air = CLEAR.repeat(Math.abs(right))
  return right > 0 ? air + row.slice(0, -right) : row.slice(-right) + air
}

interface Pixel {
  readonly x: number
  readonly y: number
  readonly letter: string
}

/** What hangs down in the usual picture and is gone in the other one, each arm by itself. */
function loweredArms(raised: Drawing, usual: Drawing): Pixel[][] {
  const gone = usual.rows.flatMap((row, y) =>
    [...row].flatMap((letter, x) => (letter !== CLEAR && raised.rows[y][x] === CLEAR ? [{ x, y, letter }] : [])),
  )
  return gone.reduce<Pixel[][]>((arms, pixel) => {
    const isBeside = (arm: readonly Pixel[]) =>
      arm.some(({ x, y }) => Math.max(Math.abs(x - pixel.x), Math.abs(y - pixel.y)) === 1)
    return [...arms.filter((arm) => !isBeside(arm)), [...arms.filter(isBeside).flat(), pixel]]
  }, [])
}

/** An arm swings by itself, so a hand can hang beside a leg while the body went up. */
function withoutArms({ rows, colours }: Drawing, arms: readonly (readonly Pixel[])[]): string[] {
  const swings = [0, -1, 1, -2, 2].flatMap((down) => [0, -1, 1, -2, 2].map((right) => ({ down, right })))
  return arms.reduce(
    (left, arm) => {
      const swing = swings.find(({ down, right }) =>
        arm.every(({ x, y, letter }) => rows[y + down]?.[x + right] === letter),
      )
      if (!swing) return left
      const isArm = (x: number, y: number) => arm.some((one) => one.x + swing.right === x && one.y + swing.down === y)
      // Where hand and leg are one, the dark edge is that of the leg.
      const isEdge = (x: number, y: number) =>
        [x - 1, x + 1].some((beside) => {
          const colour = colours[rows[y][beside]]
          return colour && !isArm(beside, y) && lightnessOf(colours[rows[y][x]]) < lightnessOf(colour)
        })
      return left.map((row, y) => [...row].map((letter, x) => (isArm(x, y) && !isEdge(x, y) ? CLEAR : letter)).join(''))
    },
    [...rows],
  )
}
