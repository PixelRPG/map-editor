import { type Colour, colourOf } from './colour.ts'
import { DrawingError, DrawingProblem } from './drawing.error.ts'

/** What stands for a pixel nothing is drawn on. */
export const CLEAR = '.'

/** How a clear pixel is shown where a picture lies underneath and has something: to be read only. */
export const BENEATH = ','

/** Which colour each letter is. */
export type Colours = Readonly<Record<string, Colour>>

/**
 * A picture as rows of letters, one letter for each pixel. All rows are equally
 * long and every letter is in `colours`: {@link drawing} makes sure of it, and
 * every edit answers a new one.
 */
export interface Drawing {
  readonly rows: readonly string[]
  readonly colours: Colours
}

export interface Size {
  readonly width: number
  readonly height: number
}

/** A place in a picture. Both count from 0, from the top left. */
export interface Place {
  readonly row: number
  readonly column: number
}

export interface Area extends Place, Size {}

/** At most so many wrong places are named: whoever counted wrong once did it often. */
const NAMED = 8

/**
 * Rows somebody wrote, as a picture. Blanks between the letters are for the eye
 * and are left out. Throws a {@link DrawingError} for rows that are not `size`,
 * or without one not equally long; nothing is filled up or cut off.
 */
export function drawing(rows: readonly string[], colours: Colours, size?: Size): Drawing {
  const letters = rows.map(withoutBlanks)
  const width = size?.width ?? usualLength(letters)
  checkLengths(letters, width)
  if (size && letters.length !== size.height) {
    throw new DrawingError(DrawingProblem.RowCount, `There are ${letters.length} rows, not ${size.height}.`)
  }
  const legend = checkedColours(colours)
  checkLetters(letters, legend)
  return { rows: letters, colours: legend }
}

/** A picture with nothing on it yet. */
export function clearDrawing({ width, height }: Size, colours: Colours = {}): Drawing {
  return drawing(new Array<string>(height).fill(CLEAR.repeat(width)), colours, { width, height })
}

export function sizeOf({ rows }: Pick<Drawing, 'rows'>): Size {
  return { width: rows[0]?.length ?? 0, height: rows.length }
}

/** Throws unless both are equally large, as a picture and one that lies underneath have to be. */
export function checkSameSize(one: Size, other: Size): void {
  if (one.width === other.width && one.height === other.height) return
  const [size, otherSize] = [one, other].map(({ width, height }) => `${width}x${height}`)
  throw new DrawingError(DrawingProblem.Size, `One picture is ${size}, the other one ${otherSize}.`)
}

export function withoutBlanks(row: string): string {
  return row.replace(/\s/g, '')
}

/** Throws for every row that is not `width` letters long, all in one go. */
export function checkLengths(rows: readonly string[], width: number, firstRow = 0): void {
  const wrong = rows.flatMap((row, i) => (row.length === width ? [] : [{ row, number: firstRow + i }]))
  if (width > 0 && rows.length > 0 && wrong.length === 0) return
  if (wrong.length === 0)
    throw new DrawingError(DrawingProblem.RowCount, 'A picture has at least one row and one letter.')
  const lines = wrong.slice(0, NAMED).map(({ row, number }) => {
    const by = row.length - width
    return `Row ${number} has ${row.length} letters, not ${width} (${Math.abs(by)} too ${by > 0 ? 'many' : 'few'}): ${row}`
  })
  throw new DrawingError(DrawingProblem.RowLength, [...lines, ...more(wrong.length)].join('\n'))
}

/** Throws for every letter that is not in `colours`. */
export function checkLetters(rows: readonly string[], colours: Colours, firstRow = 0): void {
  const wrong = rows.flatMap((row, i) =>
    [...row].flatMap((letter, column) =>
      letter === CLEAR || Object.hasOwn(colours, letter)
        ? []
        : [`"${letter}" in row ${firstRow + i}, column ${column}`],
    ),
  )
  if (wrong.length === 0) return
  const known = Object.keys(colours).join(' ')
  const places = [...wrong.slice(0, NAMED), ...more(wrong.length)].join('; ')
  throw new DrawingError(
    DrawingProblem.Letter,
    `No colour belongs to ${places}. There are: ${known} and ${CLEAR} for clear.`,
  )
}

/** One printed sign that is neither {@link CLEAR} nor what stands between a row and its number. */
const LETTER = /^[!-~]$/
const TAKEN = [CLEAR, BENEATH, '|']

export function checkedColours(colours: Colours): Colours {
  return Object.fromEntries(
    Object.entries(colours).map(([letter, colour]) => {
      if (LETTER.test(letter) && !TAKEN.includes(letter)) return [letter, colourOf(colour)]
      throw new DrawingError(
        DrawingProblem.Letter,
        `"${letter}" cannot stand for a colour: take one letter, digit or sign.`,
      )
    }),
  )
}

const more = (count: number): string[] => (count > NAMED ? [`and ${count - NAMED} more`] : [])

/** The length most rows have: then the message names the few that are wrong. */
function usualLength(rows: readonly string[]): number {
  const counts = new Map<number, number>()
  for (const { length } of rows) counts.set(length, (counts.get(length) ?? 0) + 1)
  return [...counts].reduce((best, next) => (next[1] > best[1] ? next : best), [0, 0])[0]
}
