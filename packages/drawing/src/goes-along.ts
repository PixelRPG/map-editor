import type { ChangedPixel, PixelChange } from './change.ts'
import type { Colour } from './colour.ts'
import { checkSameSize } from './drawing.ts'
import { colourAt, type Picture } from './picture.ts'

/** Where in another picture of the same figure one finds a pixel of this one. */
export interface Along {
  /** The other picture looks to the other side. */
  readonly isMirrored: boolean
  /** So far to the right and down the figure is there, once it is mirrored. */
  readonly right: number
  readonly down: number
  /** The first row of the legs, which move by themselves. The height of the picture when nothing does. */
  readonly legs: number
}

/** What a change to one picture is for another one of the same figure. */
export interface ChangeAlong {
  readonly change: PixelChange
  /** Some of it would be outside the other picture: a step is higher up than who stands. */
  readonly isCut: boolean
}

/** This much of a figure is legs, and never less than two rows. */
const LEG_SHARE = 0.25
const FEWEST_LEG_ROWS = 2
/** So much above the legs has to be the same, or a stroke would land somewhere else: a king who leans to one side. */
const ALIKE = 0.75
const FURTHEST = 3

/** The nearest first, so of two places that fit as well as each other a figure does not wander. */
const SHIFTS = Array.from({ length: (2 * FURTHEST + 1) ** 2 }, (_, at) => ({
  right: (at % (2 * FURTHEST + 1)) - FURTHEST,
  down: Math.floor(at / (2 * FURTHEST + 1)) - FURTHEST,
})).sort((a, b) => Math.abs(a.right) + Math.abs(a.down) - Math.abs(b.right) - Math.abs(b.down))

/**
 * How `other` shows the figure of `standing`: a step is mostly the same picture
 * a pixel higher, on other legs. `null` when the two are too different, or one is empty.
 */
export function alongBetween(standing: Picture, other: Picture, isMirrored = false): Along | null {
  checkSameSize(standing, other)
  const { width, height } = standing
  const [from, to] = [coloursOf(standing), coloursOf(other)]
  const legs = legRowOf(from, width)
  const alike = ({ right, down }: Pick<Along, 'right' | 'down'>, rows: number): number => {
    let [drawn, same] = [0, 0]
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < width; x++) {
        const [toX, toY] = [(isMirrored ? width - 1 - x : x) + right, y + down]
        const isInside = toX >= 0 && toY >= 0 && toX < width && toY < height
        const [one, two] = [from[y * width + x], isInside ? to[toY * width + toX] : null]
        if (one === null && two === null) continue
        drawn++
        if (one === two) same++
      }
    }
    return drawn === 0 ? 0 : same / drawn
  }
  const shares = SHIFTS.map((shift) => alike(shift, legs))
  const best = Math.max(...shares)
  if (best < ALIKE) return null
  const shift = SHIFTS[shares.indexOf(best)]
  return { isMirrored, ...shift, legs: alike(shift, height) === 1 ? height : legs }
}

/**
 * What of `change`, made to `standing`, goes along into `other`. Both are the
 * pictures from before it. A pixel goes along where the other picture showed
 * the same, so what somebody drew there by hand stays. In the legs only what is
 * drawn gets another colour: beside them a new pixel would hang in the air.
 */
export function changeAlong(change: PixelChange, along: Along, standing: Picture, other: Picture): ChangeAlong {
  const { width, height } = standing
  const cells: ChangedPixel[] = []
  let isCut = false
  for (const [x, y, colour] of change.cells) {
    const before = colourAt(standing, x, y)
    if (colour === before || (before === null && y >= along.legs)) continue
    const [toX, toY] = [(along.isMirrored ? width - 1 - x : x) + along.right, y + along.down]
    if (toX < 0 || toY < 0 || toX >= width || toY >= height) isCut ||= colour !== null
    else if (colourAt(other, toX, toY) === before) cells.push([toX, toY, colour])
  }
  return { change: { cells }, isCut }
}

function coloursOf(picture: Picture): (Colour | null)[] {
  const { width, height } = picture
  return Array.from({ length: width * height }, (_, at) => colourAt(picture, at % width, Math.floor(at / width)))
}

function legRowOf(colours: readonly (Colour | null)[], width: number): number {
  const [first, last] = [colours.findIndex(Boolean), colours.findLastIndex(Boolean)]
  if (first < 0) return 0
  const [top, ground] = [first, last].map((at) => Math.floor(at / width))
  return ground + 1 - Math.max(FEWEST_LEG_ROWS, Math.round((ground - top + 1) * LEG_SHARE))
}
