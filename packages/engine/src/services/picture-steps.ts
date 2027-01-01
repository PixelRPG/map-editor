import type { AnimationFrame, MovesWithNeighbours } from '../types/data/index.ts'

/** A step is never shorter, whatever a file says: each one is a frame the editor has to draw at rest. */
const SHORTEST_STEP_MS = 50
/** So that no sum of steps leaves the numbers one can count with. */
const LONGEST_STEP_MS = 3_600_000

/** A cell of the map, or of a picture of several tiles. */
export interface Cell {
  readonly x: number
  readonly y: number
}

/** The steps of a picture by the clock. All times are in ms and begin with the first step. */
export interface PictureSteps {
  /** When each step begins. */
  readonly starts: readonly number[]
  readonly loopMs: number
  readonly neighbours: MovesWithNeighbours
  /** Where the picture is in the one of several tiles it belongs to; (0,0) for one by itself. */
  readonly inPiece: Cell
}

export function pictureSteps(
  frames: readonly Pick<AnimationFrame, 'duration'>[],
  neighbours: MovesWithNeighbours = 'apart',
  inPiece: Cell = { x: 0, y: 0 },
): PictureSteps {
  const starts: number[] = []
  let loopMs = 0
  for (const { duration } of frames) {
    starts.push(loopMs)
    loopMs += Math.min(LONGEST_STEP_MS, Math.max(SHORTEST_STEP_MS, duration))
  }
  return { starts, loopMs, neighbours, inPiece }
}

const modulo = (value: number, by: number): number => ((value % by) + by) % by

/** A number for a cell that says nothing about the one for the cell beside it. */
function scattered({ x, y }: Cell): number {
  let bits = Math.imul(x ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(y ^ 0x7f4a7c15, 0xc2b2ae35)
  bits = Math.imul(bits ^ (bits >>> 15), 0x2c1b3c6d)
  return (bits ^ (bits >>> 13)) >>> 0
}

/**
 * The step a picture begins with in `cell`. Whole steps and no time in between: so all of a meadow
 * change in the same moment, and between two of these nothing has to be drawn.
 */
function firstStep({ starts, neighbours, inPiece }: PictureSteps, cell: Cell): number {
  if (neighbours === 'together') return 0
  const [x, y] = [cell.x - inPiece.x, cell.y - inPiece.y]
  // The wind comes from the left, and its front is not as straight as a ruler.
  return neighbours === 'wind' ? modulo(-x - (y >> 1), starts.length) : scattered({ x, y }) % starts.length
}

/** Which step the picture in `cell` shows at `ms`. */
export function pictureStepAt(steps: PictureSteps, ms: number, cell: Cell): number {
  const { starts, loopMs } = steps
  const at = modulo(ms + starts[firstStep(steps, cell)], loopMs)
  let step = starts.length - 1
  while (step > 0 && starts[step] > at) step--
  return step
}

/** How long after `ms` the first picture with these steps takes the next one, in whatever cell it is. */
export function untilNextStep({ starts, loopMs, neighbours }: PictureSteps, ms: number): number {
  if (starts.length < 2) return Number.POSITIVE_INFINITY
  const begins = neighbours === 'together' ? [0] : starts
  let soonest = loopMs
  for (const begin of begins) {
    for (const start of starts) soonest = Math.min(soonest, loopMs - modulo(ms + begin - start, loopMs))
  }
  return soonest
}
