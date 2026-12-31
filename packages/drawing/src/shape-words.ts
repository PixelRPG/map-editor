import type { Area, Place } from './drawing.ts'
import { DrawingError, DrawingProblem } from './drawing.error.ts'
import { boxPlaces, ellipsePlaces, linePlaces, polygonPlaces } from './places.ts'

/** `7`, or `7-12` for all from the one to the other. Also below 0: a shape may begin outside. */
const RANGE = '-?\\d+(?:-\\d+)?'
const AREA = new RegExp(`^(box|oval)( outline)? row (${RANGE}) column (${RANGE})$`)
const POINT = '-?\\d+ column -?\\d+'
const POINTS = new RegExp(`^(line|polygon) row (${POINT}(?: to row ${POINT})+)$`)
const DOTS_IN_ROWS = `row ${RANGE} column ${RANGE}(?: ${RANGE})*`
const DOTS = new RegExp(`^dots (${DOTS_IN_ROWS}(?: ${DOTS_IN_ROWS})*)$`)

/** No picture reaches this far, so a row or a column beyond it is a slip and would cost all the memory there is. */
const FARTHEST = 512

const EXAMPLES = [
  'oval row 2-17 column 7-23',
  'box outline row 0-15 column 0-15',
  'line row 4 column 6 to row 9 column 12',
  'polygon row 1 column 8 to row 14 column 2 to row 14 column 14',
  'dots row 5 column 3-6 9 row 7 column 4',
]

/**
 * The pixels of a shape somebody wrote down: `oval row 2-17 column 7-23`. Always
 * with the words row and column, because two bare numbers are mixed up sooner or
 * later. A shape may go over the edge of a picture; who paints it leaves that out.
 */
export function placesOf(words: string): Place[] {
  const text = words.replace(/[\s,]+/g, ' ').trim()
  const far = text.match(/\d+/g)?.find((number) => Number(number) > FARTHEST)
  if (far) {
    const why = `${far} is far outside of any picture: rows and columns go up to ${FARTHEST}`
    throw new DrawingError(DrawingProblem.Shape, `"${words}" is too large. ${why}.`)
  }
  const [, kind, outline, rows, columns] = AREA.exec(text) ?? []
  if (kind) {
    const area = areaOf(rangeOf(rows, words), rangeOf(columns, words))
    return (kind === 'box' ? boxPlaces : ellipsePlaces)(area, outline ? 'outline' : 'full')
  }
  const [, way, corners] = POINTS.exec(text) ?? []
  if (way) {
    const points = corners.split(' to row ').map((point) => {
      const [row, column] = point.split(' column ').map(Number)
      return { row, column }
    })
    return way === 'line' ? linePlaces(points) : polygonPlaces(points)
  }
  const [, dots] = DOTS.exec(text) ?? []
  if (dots) {
    return dots
      .split(/ ?row /)
      .slice(1)
      .flatMap((some) => {
        const [down, across] = some.split(' column ')
        return across.split(' ').flatMap((range) => boxPlaces(areaOf(rangeOf(down, words), rangeOf(range, words))))
      })
  }
  const examples = EXAMPLES.map((example) => `"${example}"`).join(', ')
  throw new DrawingError(DrawingProblem.Shape, `"${words}" is no shape. Write one like ${examples}.`)
}

interface Range {
  readonly from: number
  readonly to: number
}

function rangeOf(text: string, words: string): Range {
  const [, first, last = first] = /^(-?\d+)(?:-(\d+))?$/.exec(text) ?? []
  const [from, to] = [Number(first), Number(last)]
  if (from > to) {
    throw new DrawingError(DrawingProblem.Shape, `"${text}" in "${words}" runs backwards. Write ${to}-${from}.`)
  }
  return { from, to }
}

function areaOf(rows: Range, columns: Range): Area {
  return {
    row: rows.from,
    column: columns.from,
    width: columns.to - columns.from + 1,
    height: rows.to - rows.from + 1,
  }
}
