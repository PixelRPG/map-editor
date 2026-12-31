import type { Area, Place, Size } from './drawing.ts'
import { colourAt, type Picture } from './picture.ts'
import type { MirrorWay } from './turns.ts'

/**
 * Which pixels a shape covers, without a colour yet: so a preview, a mirror and a
 * chosen area can be put on top. In whole numbers, and also outside of a picture.
 */
export type Filling = 'outline' | 'full'

/** A line from one pixel to another, both of them in it, without a gap. The same pixels as in Pillow. */
export function lineBetween(from: Place, to: Place): Place[] {
  const across = { by: Math.abs(to.column - from.column), step: Math.sign(to.column - from.column) }
  const down = { by: Math.abs(to.row - from.row), step: Math.sign(to.row - from.row) }
  const isFlat = across.by > down.by
  const [long, short] = isFlat ? [across, down] : [down, across]
  const places: Place[] = []
  let sideways = 0
  let error = 2 * short.by - long.by
  for (let i = 0; i <= long.by; i++) {
    const [column, row] = isFlat ? [i * across.step, sideways] : [sideways, i * down.step]
    places.push({ row: from.row + row, column: from.column + column })
    if (error >= 0) {
      sideways += short.step
      error -= 2 * long.by
    }
    error += 2 * short.by
  }
  return places
}

/** From point to point, without a gap and each pixel once. */
export function linePlaces(points: readonly Place[]): Place[] {
  return eachOnce(points.slice(1).flatMap((to, i) => lineBetween(points[i], to)))
}

/** What lies between these corners, with the lines from one to the next and back to the first. */
export function polygonPlaces(corners: readonly Place[]): Place[] {
  const sides = corners.map((from, i) => ({ from, to: corners[(i + 1) % corners.length] }))
  const rows = corners.map(({ row }) => row)
  const [top, bottom] = [Math.min(...rows), Math.max(...rows)]
  const inside = Array.from({ length: Math.max(0, bottom - top + 1) }, (_, i) => top + i).flatMap((row) => {
    const crossed = sides
      .filter(({ from, to }) => from.row > row !== to.row > row)
      .map(({ from, to }) => from.column + ((row - from.row) * (to.column - from.column)) / (to.row - from.row))
      .sort((a, b) => a - b)
    // In at every first crossing, out at every second one.
    return crossed.flatMap((left, i) => (i % 2 === 0 ? between(row, Math.ceil(left), Math.floor(crossed[i + 1])) : []))
  })
  return eachOnce([...inside, ...sides.flatMap(({ from, to }) => lineBetween(from, to))])
}

export function boxPlaces(area: Area, filling: Filling = 'full'): Place[] {
  const isEdge = (at: number, length: number) => at === 0 || at === length - 1
  return placesIn(area, (x, y) => filling === 'full' || isEdge(x, area.width) || isEdge(y, area.height))
}

/** The largest ellipse in `area`, a circle in a square. The same pixels as in Pillow, which leaves out one of 1x1. */
export function ellipsePlaces(area: Area, filling: Filling = 'full'): Place[] {
  if (area.width < 1 || area.height < 1) return []
  const rim = rimOf(area.width - 1, area.height - 1)
  return placesIn(area, (x, y) => {
    const { from, to } = rim.get(Math.abs(2 * y - (area.height - 1))) ?? { from: 0, to: -1 }
    const away = Math.abs(2 * x - (area.width - 1))
    return away <= to && (filling === 'full' || away >= from)
  })
}

/** The place and all of its colour that hangs together with it, over the four sides. Nothing for a place outside. */
export function sameColourAround(picture: Picture, place: Place): Place[] {
  const { width, height } = picture
  const isInside = ({ row, column }: Place) => row >= 0 && column >= 0 && row < height && column < width
  if (!isInside(place)) return []
  const colour = colourAt(picture, place.column, place.row)
  const seen = new Uint8Array(width * height)
  const found: Place[] = []
  const visit = (next: Place) => {
    if (!isInside(next) || seen[next.row * width + next.column]) return
    seen[next.row * width + next.column] = 1
    if (colourAt(picture, next.column, next.row) === colour) found.push(next)
  }
  visit(place)
  // Grows while it is walked through.
  for (const { row, column } of found) {
    visit({ row: row - 1, column })
    visit({ row, column: column + 1 })
    visit({ row: row + 1, column })
    visit({ row, column: column - 1 })
  }
  return found
}

/** The same places in a picture of `size` that is mirrored; the ones given are not among them. */
export function mirroredPlaces(places: readonly Place[], size: Size, way: MirrorWay = 'sideways'): Place[] {
  return places.map(({ row, column }) =>
    way === 'sideways' ? { row, column: size.width - 1 - column } : { row: size.height - 1 - row, column },
  )
}

const between = (row: number, from: number, to: number): Place[] =>
  Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => ({ row, column: from + i }))

function eachOnce(places: readonly Place[]): Place[] {
  return [...new Map(places.map((place) => [`${place.row} ${place.column}`, place])).values()]
}

function placesIn({ row, column, width, height }: Area, isIn: (x: number, y: number) => boolean): Place[] {
  const places: Place[] = []
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) if (isIn(x, y)) places.push({ row: row + y, column: column + x })
  }
  return places
}

/**
 * A quarter of the rim of an ellipse: for each distance of a row from the middle
 * the nearest and the farthest pixel. All in half pixels, so that even and odd
 * sizes have their middle. From the side to the top, always to the neighbour
 * that lies closest to the true curve.
 */
function rimOf(width: number, height: number): Map<number, { from: number; to: number }> {
  const off = (x: number, y: number) => Math.abs((width * y) ** 2 + (height * x) ** 2 - (width * height) ** 2)
  const rim = new Map<number, { from: number; to: number }>()
  let [x, y] = [width, height % 2]
  while (true) {
    rim.set(y, { from: x, to: rim.get(y)?.to ?? x })
    if (x === width % 2 && y === height) return rim
    const nexts = [[x, y + 2]]
    if (x > 1) nexts.push([x - 2, y + 2], [x - 2, y])
    ;[x, y] = nexts.reduce((best, next) => (off(next[0], next[1]) < off(best[0], best[1]) ? next : best))
  }
}
