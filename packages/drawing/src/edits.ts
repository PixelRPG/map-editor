import { blended, type Colour } from './colour.ts'
import {
  type Area,
  CLEAR,
  checkedColours,
  checkLengths,
  checkLetters,
  type Colours,
  type Drawing,
  type Place,
  sizeOf,
  withoutBlanks,
} from './drawing.ts'
import { DrawingError, DrawingProblem } from './drawing.error.ts'
import { letterFor } from './letters.ts'

/** Whether a clear pixel of what is put on a picture wipes away what was there, or lets it stand. */
export type OnClear = 'wipes' | 'keeps'

/** Whole rows anew, by their number. */
export function withRows(drawing: Drawing, rows: Readonly<Record<number, string>>): Drawing {
  const { width, height } = sizeOf(drawing)
  const next = [...drawing.rows]
  const problems: DrawingError[] = []
  for (const [key, text] of Object.entries(rows)) {
    const number = Number(key)
    if (!Number.isInteger(number) || number < 0 || number >= height) {
      throw new DrawingError(DrawingProblem.Outside, `There is no row ${key}: the rows are 0 to ${height - 1}.`)
    }
    const row = withoutBlanks(text)
    problems.push(...problemIn(() => checkLengths([row], width, number)))
    problems.push(...problemIn(() => checkLetters([row], drawing.colours, number)))
    next[number] = row
  }
  if (problems.length > 0)
    throw new DrawingError(problems[0].problem, problems.map(({ message }) => message).join('\n'))
  return { ...drawing, rows: next }
}

/** A smaller picture put on a larger one with its top left at `place`, both in the letters of the larger. */
export function withBlock(
  drawing: Drawing,
  place: Place,
  block: readonly string[],
  onClear: OnClear = 'wipes',
): Drawing {
  const rows = block.map(withoutBlanks)
  const width = rows[0]?.length ?? 0
  checkLengths(rows, width)
  checkLetters(rows, drawing.colours)
  checkInside(drawing, { ...place, width, height: rows.length })
  return {
    ...drawing,
    rows: drawing.rows.map((row, y) => {
      const put = rows[y - place.row]
      if (put === undefined) return row
      const under = row.slice(place.column, place.column + width)
      const seen =
        onClear === 'wipes' ? put : [...put].map((letter, x) => (letter === CLEAR ? under[x] : letter)).join('')
      return row.slice(0, place.column) + seen + row.slice(place.column + width)
    }),
  }
}

/** Part of a picture as one of its own. */
export function cutOut(drawing: Drawing, area: Area): Drawing {
  checkInside(drawing, area)
  const { row, column, width, height } = area
  return { ...drawing, rows: drawing.rows.slice(row, row + height).map((line) => line.slice(column, column + width)) }
}

/**
 * Another picture put on this one, whose clear pixels let this one stand and
 * whose see-through ones mix with it. A letter that is another colour there gets
 * one of its own here, so both look as they did.
 */
export function withPicture(drawing: Drawing, place: Place, other: Drawing): Drawing {
  checkInside(drawing, { ...place, ...sizeOf(other) })
  const legend = new Legend(drawing.colours)
  const rows = drawing.rows.map((row, y) => {
    const put = other.rows[y - place.row]
    if (put === undefined) return row
    const end = place.column + put.length
    // Only what lies below it: a ground is put together of hundreds of small ones.
    const changed = [...row.slice(place.column, end)]
      .map((under, x) => {
        const over = put[x]
        if (over === CLEAR) return under
        const colour = other.colours[over]
        const isMixed = under !== CLEAR && colour.length > SOLID_LENGTH
        return isMixed ? legend.letterOf(blended(colour, drawing.colours[under])) : legend.letterOf(colour, over)
      })
      .join('')
    return row.slice(0, place.column) + changed + row.slice(end)
  })
  return { rows, colours: legend.colours }
}

/** More colours, or other ones for letters that are there: every pixel of that letter changes with it. */
export function withColours(drawing: Drawing, colours: Colours): Drawing {
  return { ...drawing, colours: { ...drawing.colours, ...checkedColours(colours) } }
}

/** Letters by other letters, all at the same time, so two can change places. Only in `area` where there is one. */
export function withLetters(drawing: Drawing, letters: Readonly<Record<string, string>>, area?: Area): Drawing {
  const strange = Object.entries(letters)
    .flat()
    .filter((letter) => letter !== CLEAR && !Object.hasOwn(drawing.colours, letter))
  if (strange.length > 0) {
    const names = strange.map((letter) => `"${letter}"`).join(', ')
    throw new DrawingError(DrawingProblem.Letter, `No colour belongs to ${names}. Give it one first.`)
  }
  if (area) checkInside(drawing, area)
  const { row, column, width, height } = area ?? { row: 0, column: 0, ...sizeOf(drawing) }
  const isIn = (x: number, y: number) => x >= column && x < column + width && y >= row && y < row + height
  const rows = drawing.rows.map((line, y) =>
    [...line].map((letter, x) => (isIn(x, y) && Object.hasOwn(letters, letter) ? letters[letter] : letter)).join(''),
  )
  return { ...drawing, rows }
}

export function checkInside(drawing: Drawing, { row, column, width, height }: Area): void {
  const size = sizeOf(drawing)
  const isWhole = [row, column, width, height].every(Number.isInteger)
  if (isWhole && row >= 0 && column >= 0 && width > 0 && height > 0) {
    if (row + height <= size.height && column + width <= size.width) return
  }
  const what = `${width}x${height} at row ${row}, column ${column}`
  throw new DrawingError(DrawingProblem.Outside, `${what} is not inside the picture of ${size.width}x${size.height}.`)
}

/** How long a colour is that lets nothing through: `#rrggbb`. */
const SOLID_LENGTH = 7

/** Colours that grow while something is put on a picture. */
export class Legend {
  readonly colours: Record<string, Colour>
  private readonly _letters = new Map<Colour, string>()

  constructor(colours: Colours) {
    this.colours = { ...colours }
  }

  /** The letter of `colour`: `wish` where that is free or means it, else one that means it already, else a new one. */
  letterOf(colour: Colour, wish?: string): string {
    if (wish && this.colours[wish] === colour) return wish
    const known = this._letters.get(colour) ?? Object.keys(this.colours).find((key) => this.colours[key] === colour)
    const isFree = wish !== undefined && !Object.hasOwn(this.colours, wish)
    const letter = known ?? (isFree ? wish : letterFor(colour, this.colours))
    if (!letter) {
      throw new DrawingError(DrawingProblem.TooManyColours, 'Both together have more colours than there are letters.')
    }
    this.colours[letter] = colour
    this._letters.set(colour, letter)
    return letter
  }
}

/**
 * The same pictures with one legend for all: a letter is one colour in each of
 * them. The letters of the first one stay; the others keep theirs where they can.
 */
export function inOneLegend(drawings: readonly Drawing[]): Drawing[] {
  const legend = new Legend(drawings[0]?.colours ?? {})
  const lettered = drawings.map(({ rows, colours }) =>
    rows.map((row) =>
      [...row].map((letter) => (letter === CLEAR ? CLEAR : legend.letterOf(colours[letter], letter))).join(''),
    ),
  )
  return lettered.map((rows) => ({ rows, colours: { ...legend.colours } }))
}

function problemIn(check: () => void): DrawingError[] {
  try {
    check()
    return []
  } catch (error) {
    if (error instanceof DrawingError) return [error]
    throw error
  }
}
