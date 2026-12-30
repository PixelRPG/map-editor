/**
 * Which cells a map has. A map can start left of or above cell (0,0): when
 * room is added on those sides, everything on it keeps its coordinates and
 * only the edge moves ({@link MapData.origin}).
 *
 * Every question about the extent of a map goes through here. Comparing with
 * `columns` and `rows` alone is right for maps that never grew that way, and
 * wrong for the others.
 */
export interface MapBounds {
  readonly columns: number
  readonly rows: number
  /** The cell at the top left. Absent = (0,0). */
  readonly origin?: { readonly x: number; readonly y: number }
}

export interface MapCell {
  readonly x: number
  readonly y: number
}

/** The most and the fewest cells a side of a map can have. */
export const MAX_MAP_SIDE = 512
export const MIN_MAP_SIDE = 1

/** How far from cell (0,0) a map can begin, on either side. Far more than anybody reaches by adding room. */
export const MAX_MAP_OFFSET = 1_000_000

/** Wherever a map can be: for cells of a map whose edges may have moved since. */
export const ANY_MAP: MapBounds = {
  columns: 2 * MAX_MAP_OFFSET + 1,
  rows: 2 * MAX_MAP_OFFSET + 1,
  origin: { x: -MAX_MAP_OFFSET, y: -MAX_MAP_OFFSET },
}

/** The first column. */
export function mapLeft(bounds: MapBounds): number {
  return bounds.origin?.x ?? 0
}

/** The first row. */
export function mapTop(bounds: MapBounds): number {
  return bounds.origin?.y ?? 0
}

/** The first column that is no longer on the map. */
export function mapRight(bounds: MapBounds): number {
  return mapLeft(bounds) + bounds.columns
}

/** The first row that is no longer on the map. */
export function mapBottom(bounds: MapBounds): number {
  return mapTop(bounds) + bounds.rows
}

export function isInBounds(bounds: MapBounds, x: number, y: number): boolean {
  return x >= mapLeft(bounds) && y >= mapTop(bounds) && x < mapRight(bounds) && y < mapBottom(bounds)
}

/** The place of a cell in a list of all cells, row by row. Only for cells {@link isInBounds}. */
export function boundsIndex(bounds: MapBounds, x: number, y: number): number {
  return (y - mapTop(bounds)) * bounds.columns + (x - mapLeft(bounds))
}

/** The cell of the map that is nearest to `(x, y)`: itself when it is on the map. */
export function nearestInBounds(bounds: MapBounds, x: number, y: number): { x: number; y: number } {
  return {
    x: Math.min(Math.max(x, mapLeft(bounds)), mapRight(bounds) - 1),
    y: Math.min(Math.max(y, mapTop(bounds)), mapBottom(bounds) - 1),
  }
}

/** How many tiles a map gets on each side; below 0 it loses some there. */
export interface SideChange {
  readonly top: number
  readonly bottom: number
  readonly left: number
  readonly right: number
}

export const NO_CHANGE: SideChange = { top: 0, bottom: 0, left: 0, right: 0 }

/** The edges of `map` after `change`. */
export function boundsAfter(map: MapBounds, { top, bottom, left, right }: SideChange): MapBounds {
  return {
    columns: map.columns + left + right,
    rows: map.rows + top + bottom,
    origin: { x: mapLeft(map) - left, y: mapTop(map) - top },
  }
}

/** The least and the most one side can change while the opposite one changes by `other`. */
export function sideLimits(length: number, other: number): { lower: number; upper: number } {
  return { lower: MIN_MAP_SIDE - length - other, upper: MAX_MAP_SIDE - length - other }
}

/** The four numbers and nothing else, without an origin where it is (0,0): what is saved and sent. */
export function boundsOf(bounds: MapBounds): MapBounds {
  const { columns, rows } = bounds
  const x = mapLeft(bounds)
  const y = mapTop(bounds)
  return x === 0 && y === 0 ? { columns, rows } : { columns, rows, origin: { x, y } }
}

export function sameBounds(a: MapBounds, b: MapBounds): boolean {
  return a.columns === b.columns && a.rows === b.rows && mapLeft(a) === mapLeft(b) && mapTop(a) === mapTop(b)
}

/** Where the map is in its own pixels. */
export interface PixelRect {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

export function mapPixelRect(map: MapBounds & { readonly tileWidth: number; readonly tileHeight: number }): PixelRect {
  return {
    left: mapLeft(map) * map.tileWidth,
    top: mapTop(map) * map.tileHeight,
    width: map.columns * map.tileWidth,
    height: map.rows * map.tileHeight,
  }
}
