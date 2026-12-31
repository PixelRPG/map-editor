import { blended, type Colour } from './colour.ts'
import { CLEAR, type Drawing, type Place, sizeOf } from './drawing.ts'
import { checkInside, Legend } from './edits.ts'
import { DrawingError, DrawingProblem } from './drawing.error.ts'

/** What a thing is made of: four shades of one colour, from dark to light. */
export interface Material {
  readonly outline: Colour
  /** The side away from the light. */
  readonly dark: Colour
  readonly middle: Colour
  readonly light: Colour
}

/** What a thing darkens under itself: the green black of our games, seen through. */
export const SHADOW: Colour = '#14322846'

/** The material of a ramp from dark to light. What is lighter than its fourth colour is left for a glint. */
export function materialOf(ramp: readonly Colour[]): Material {
  if (ramp.length < 4) {
    throw new DrawingError(DrawingProblem.Colour, `A material has 4 colours from dark to light, not ${ramp.length}.`)
  }
  const [outline, dark, middle, light] = ramp
  return { outline, dark, middle, light }
}

/**
 * One body of a material: a dark outline, light from the upper left, shade at
 * the lower right. `isFlat` leaves the shade out, for a board or a wall. Where
 * the shape goes over the edge of the picture it goes on there, without an
 * outline: so a fence runs from tile to tile.
 */
export function withBody(drawing: Drawing, shape: readonly Place[], material: Material, isFlat = false): Drawing {
  return painted(drawing, bodyOf(shape, material, isFlat))
}

/**
 * Several bodies that make up one thing, as the clumps of a tree: each has its
 * own light and shade, but the outline runs around all of them together.
 */
export function withClumps(drawing: Drawing, shapes: ReadonlyArray<readonly Place[]>, material: Material): Drawing {
  const isInside = insideOf(shapes.flat())
  const dots = shapes.flatMap((shape) =>
    bodyOf(shape, material, false).map((dot) =>
      dot.colour === material.outline && isAmong(dot, isInside) ? { ...dot, colour: material.dark } : dot,
    ),
  )
  return painted(drawing, dots)
}

/** Single pixels of one colour. */
export function withDots(drawing: Drawing, places: readonly Place[], colour: Colour): Drawing {
  for (const place of places) checkInside(drawing, { ...place, width: 1, height: 1 })
  return painted(
    drawing,
    places.map((place) => ({ ...place, colour })),
  )
}

/** A shadow under what is drawn: only where nothing is, or where one sees through. */
export function withShadow(drawing: Drawing, shape: readonly Place[], colour: Colour = SHADOW): Drawing {
  const dots = shape.flatMap((place) => {
    const letter = drawing.rows[place.row]?.[place.column]
    if (letter === undefined) return []
    return [{ ...place, colour: letter === CLEAR ? colour : blended(drawing.colours[letter], colour) }]
  })
  return painted(drawing, dots)
}

interface Dot extends Place {
  readonly colour: Colour
}

const SIDES: ReadonlyArray<readonly [right: number, down: number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
]

type IsInside = (row: number, column: number) => boolean

function insideOf(shape: readonly Place[]): IsInside {
  const known = new Set(shape.map(({ row, column }) => `${row} ${column}`))
  return (row, column) => known.has(`${row} ${column}`)
}

/** Whether all four neighbours are inside, too. */
const isAmong = ({ row, column }: Place, isInside: IsInside) =>
  SIDES.every(([right, down]) => isInside(row + down, column + right))

function bodyOf(shape: readonly Place[], material: Material, isFlat: boolean): Dot[] {
  const isInside = insideOf(shape)
  return shape.map((place) => {
    const { row, column } = place
    if (!isAmong(place, isInside)) return { ...place, colour: material.outline }
    const isShaded = !isInside(row + 2, column + 2) || !isInside(row + 3, column) || !isInside(row + 3, column + 1)
    const isLit = !isInside(row - 2, column - 2) || !isInside(row - 2, column)
    if (isShaded && !isFlat) return { ...place, colour: material.dark }
    return { ...place, colour: isLit ? material.light : material.middle }
  })
}

/** The later of two dots at one place stays. What lies outside is left out. */
function painted(drawing: Drawing, dots: readonly Dot[]): Drawing {
  const { width, height } = sizeOf(drawing)
  const legend = new Legend(drawing.colours)
  const rows = drawing.rows.map((row) => [...row])
  for (const { row, column, colour } of dots) {
    if (row >= 0 && column >= 0 && row < height && column < width) rows[row][column] = legend.letterOf(colour)
  }
  return { rows: rows.map((row) => row.join('')), colours: legend.colours }
}
