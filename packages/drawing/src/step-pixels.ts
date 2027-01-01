import { type ChangedPixel, changeBetween, withChange } from './change.ts'
import { type Colour, colourOf } from './colour.ts'
import type { Size } from './drawing.ts'
import { letterFor } from './letters.ts'
import { middleColumn } from './packed-change.ts'
import { colourAt, type Picture } from './picture.ts'

/**
 * A pixel of a step that nobody drew in: it is as the picture is there, whatever somebody draws on that. It stands
 * where a colour would, so that two people who draw on one step agree about it (`PixelHistory`).
 */
export const AS_PICTURE = 'picture'

/**
 * What one step of a picture that moves has of its own, in letters. Only the box around it is written, and nothing at
 * all for a step that looks as the picture does. The colours are those of this step: two people who each draw on
 * another one may use one letter for two colours.
 */
export interface StepPixels {
  /** Where the box begins, counted from `middleColumn` of the picture and from its top. */
  readonly x?: number
  readonly y?: number
  readonly colours?: Readonly<Record<string, Colour>>
  /** `.` is as the picture, `-` is clear. */
  readonly rows?: readonly string[]
}

const SAME = '.'
const CLEARED = '-'
/** What `-` is taken for while letters are given out. */
const TAKEN = { [CLEARED]: '#000000' }
/** Behind the letters one can type: signs that are wide and never join. A photo has thousands of colours. */
const MORE_LETTERS = 0x4e00

/** The pixels of a picture of this size in letters, always the same ones for the same pixels. */
export function stepPixelsOf(cells: readonly ChangedPixel[], size: Size): StepPixels {
  const own = cells.filter(([, , colour]) => colour !== AS_PICTURE).sort(([x1, y1], [x2, y2]) => y1 - y2 || x1 - x2)
  if (own.length === 0) return {}
  const [left, right] = own.reduce(([min, max], [x]) => [Math.min(min, x), Math.max(max, x)], [own[0][0], own[0][0]])
  const top = own[0][1]
  const rows = Array.from({ length: own[own.length - 1][1] - top + 1 }, () =>
    new Array<string>(right - left + 1).fill(SAME),
  )
  const taken: Record<string, Colour> = { ...TAKEN }
  const letters = new Map<Colour | null, string>([[null, CLEARED]])
  for (const [x, y, colour] of own) {
    const letter =
      letters.get(colour) ?? letterFor(colour as Colour, taken) ?? String.fromCharCode(MORE_LETTERS + letters.size)
    if (colour !== null) taken[letter] = colour
    letters.set(colour, letter)
    rows[y - top][x - left] = letter
  }
  const { [CLEARED]: _, ...colours } = taken
  return { x: left - middleColumn(size), y: top, colours, rows: rows.map((row) => row.join('')) }
}

/** The way back. The step may come out of any file or from a friend: what is no pixel of such a picture is left out. */
export function cellsOfStep(step: StepPixels, { width, height }: Size): ChangedPixel[] {
  const { x = 0, y: top = 0, rows = [] } = step
  const left = x + middleColumn({ width, height })
  const colours = new Map(Object.entries(step.colours ?? {}).flatMap(([letter, text]) => knownColour(letter, text)))
  return rows.slice(0, height).flatMap((row, i) =>
    [...row.slice(0, width)].flatMap((letter, j): ChangedPixel[] => {
      const [column, row] = [left + j, top + i]
      const colour = letter === CLEARED ? null : colours.get(letter)
      return colour === undefined || column < 0 || row < 0 || column >= width || row >= height
        ? []
        : [[column, row, colour]]
    }),
  )
}

function knownColour(letter: string, text: unknown): [string, Colour][] {
  try {
    return [[letter, colourOf(String(text))]]
  } catch {
    return []
  }
}

/** How the step looks. */
export const withStep = (picture: Picture, step: StepPixels): Picture =>
  step.rows ? withChange(picture, { cells: cellsOfStep(step, picture) }) : picture

/**
 * What somebody draws on a step, as it is meant: a pixel that gets the colour the picture has there is the picture's
 * again, and goes along with it from then on.
 */
export const drawnOnStep = (picture: Picture, cells: readonly ChangedPixel[]): ChangedPixel[] =>
  cells.map(([x, y, colour]) => [x, y, colour === colourAt(picture, x, y) ? AS_PICTURE : colour])

/** One step of something that moves, and how long it stays. */
interface Moment {
  readonly picture: Picture
  readonly ms: number
}

/**
 * The moments of a picture as steps of its own, to draw on: first the picture itself, then what is different from it
 * in each. Of more than `most` some are left out evenly, and the others stay as much longer.
 */
export function stepsOfMoments(
  picture: Picture,
  moments: readonly Moment[],
  most: number,
): { readonly ms: number; readonly pixels: StepPixels }[] {
  const all: { ms: number; pixels: StepPixels }[] = []
  for (const moment of moments) {
    const pixels = stepPixelsOf(changeBetween(picture, moment.picture).cells, picture)
    const last = all.at(-1)
    if (last && isSameStep(last.pixels, pixels)) last.ms += moment.ms
    else all.push({ ms: moment.ms, pixels })
  }
  const rest = all.findIndex(({ pixels }) => !pixels.rows)
  const turned = [...all.slice(Math.max(0, rest)), ...all.slice(0, Math.max(0, rest))]
  // It never rests: then it does for as long as its first step, or there would be nowhere to draw the picture itself.
  const whole = rest < 0 && turned.length > 0 ? [{ ms: turned[0].ms, pixels: {} }, ...turned] : turned
  const last = whole.at(-1)
  if (whole.length > 1 && last && !last.pixels.rows) {
    whole[0].ms += last.ms
    whole.pop()
  }
  const left = Math.min(most, whole.length)
  return Array.from({ length: left }, (_, at) => {
    const [from, to] = [at, at + 1].map((n) => Math.round((n * whole.length) / left))
    return { ms: whole.slice(from, to).reduce((sum, { ms }) => sum + ms, 0), pixels: whole[from].pixels }
  })
}

const isSameStep = (one: StepPixels, other: StepPixels): boolean => JSON.stringify(one) === JSON.stringify(other)
