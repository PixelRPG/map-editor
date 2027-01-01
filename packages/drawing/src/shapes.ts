import type { Area, Place } from './drawing.ts'
import type { HandMove } from './drawing-tool.ts'
import type { Picture } from './picture.ts'
import { boxPlaces, ellipsePlaces, lineBetween, mirroredPlaces } from './places.ts'

/** What somebody draws from one point to another. */
export enum Shape {
  Line = 'line',
  Box = 'box',
  FullBox = 'full-box',
  Circle = 'circle',
  FullCircle = 'full-circle',
}

/** How a shape is drawn. */
export interface ShapeWay {
  /** The other half of the picture gets the same. */
  readonly isMirrored?: boolean
  /** All sides are equally long; a line goes straight or exactly aslant. */
  readonly isEven?: boolean
}

/** The places of `shape` from where the hand came down to where it is now. Some may lie outside of the picture. */
export function shapePlaces(
  shape: Shape,
  picture: Picture,
  { from, to }: HandMove,
  { isMirrored = false, isEven = false }: ShapeWay = {},
): readonly Place[] {
  const places = PLACES[shape](from, isEven ? evenEnd(shape, from, to) : to)
  return isMirrored ? [...places, ...mirroredPlaces(places, picture)] : places
}

/** Each of them from one corner to the other, or from end to end. */
export const PLACES: Readonly<Record<Shape, (from: Place, to: Place) => Place[]>> = {
  [Shape.Line]: lineBetween,
  [Shape.Box]: (from, to) => boxPlaces(areaBetween(from, to), 'outline'),
  [Shape.FullBox]: (from, to) => boxPlaces(areaBetween(from, to)),
  [Shape.Circle]: (from, to) => ellipsePlaces(areaBetween(from, to), 'outline'),
  [Shape.FullCircle]: (from, to) => ellipsePlaces(areaBetween(from, to)),
}

/** The area with these two in its corners, whichever way one went. */
export function areaBetween(from: Place, to: Place): Area {
  return {
    row: Math.min(from.row, to.row),
    column: Math.min(from.column, to.column),
    width: Math.abs(to.column - from.column) + 1,
    height: Math.abs(to.row - from.row) + 1,
  }
}

/** Where the shape ends so that it is even, on the side the hand is on: as far as the hand went the farther way. */
function evenEnd(shape: Shape, from: Place, to: Place): Place {
  const [across, down] = [to.column - from.column, to.row - from.row]
  const length = Math.max(Math.abs(across), Math.abs(down))
  const isLine = shape === Shape.Line
  // A line that is closer to straight than to aslant.
  if (isLine && 2 * Math.abs(down) < length) return { row: from.row, column: to.column }
  if (isLine && 2 * Math.abs(across) < length) return { row: to.row, column: from.column }
  const side = (by: number) => (by < 0 ? -length : length)
  return { row: from.row + side(down), column: from.column + side(across) }
}
