import type { Place } from './drawing.ts'
import type { HandMove } from './drawing-tool.ts'
import { linePlaces } from './places.ts'
import { PLACES, Shape } from './shapes.ts'

/** Where the hand was, counted in pixels of the picture, with what is behind the comma. */
export interface HandPoint {
  readonly x: number
  readonly y: number
}

/** What a stroke by hand looks like, from one corner to the other; a line from its beginning to its end. */
export interface Meant extends HandMove {
  readonly shape: Shape.Line | Shape.Box | Shape.Circle
}

interface Rim {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}

/** Shorter than this nobody sees what it was to be: in pixels of the picture, and of the screen. */
const SHORTEST_LINE = { dots: 7, screen: 48 }
const SMALLEST_SHAPE = { dots: 5, screen: 40 }
/** So far a hand trembles, in pixels of the screen; what is large may be off by a share of its size. */
const TREMBLE = 5
const SAMPLES = 72
/** A line lies within this share of its length, and is hardly longer than the way it goes. */
const LINE_OFF = 0.05
const LINE_DETOUR = 1.1
/** A round that is closed: what may be missing between its ends, and how much longer than the rim it may be. */
const GAP = 0.4
const ROUND = { least: 0.8, most: 1.25 }
/** How far the stroke lies from the rim, as a share of half the size: on the whole, and in its worst place. */
const BOX_OFF = { mean: 0.1, most: 0.28 }
const CIRCLE_OFF = { mean: 0.1, most: 0.25 }
/** The very worst places do not count: the ends of a stroke often go astray. */
const WORST = 0.94
/** A circle turns by 30 degrees over so many samples; this is the cosine of what is a tip. */
const TURN = Math.round(SAMPLES / 12)
const SHARPEST = Math.cos((60 * Math.PI) / 180)
/** One of the two has to fit so much better than the other. */
const CLEARER = 1.15
/** Of two sides, and of a line that goes a little aslant: so small a difference was not meant. */
const ALMOST_EVEN = 0.13
const ALMOST_STRAIGHT = 0.07

/**
 * The line, the box or the circle a stroke looks like. `null` when it may be something else, for a wrong guess
 * takes away what somebody drew, and when it is as clean already: who draws dot by dot may rest at a corner and go
 * on. `dotSize` is how large a pixel of the picture is on the screen, for a hand trembles
 * there, however near the picture is.
 */
export function shapeMeant(points: readonly HandPoint[], dotSize: number): Meant | null {
  const length = lengthOf(points)
  if (!length) return null
  const way = evenlyAlong(points, length)
  const meant = lineMeant(way, length, dotSize) ?? roundMeant(way, length, dotSize)
  return meant && !isCleanAlready(points, meant) ? meant : null
}

function isCleanAlready(points: readonly HandPoint[], { shape, from, to }: Meant): boolean {
  const name = ({ row, column }: Place) => `${row} ${column}`
  const drawn = new Set(linePlaces(points.map(placeOf)).map(name))
  const clean = PLACES[shape](from, to).map(name)
  return drawn.size === new Set(clean).size && clean.every((place) => drawn.has(place))
}

function lineMeant(way: readonly HandPoint[], length: number, dotSize: number): Meant | null {
  const [from, to] = [way[0], way[way.length - 1]]
  const reach = distance(from, to)
  if (reach < Math.max(SHORTEST_LINE.dots, SHORTEST_LINE.screen / dotSize) || length > reach * LINE_DETOUR) return null
  const most = Math.max(TREMBLE / dotSize, reach * LINE_OFF)
  const off = ({ x, y }: HandPoint) => Math.abs((to.x - from.x) * (y - from.y) - (to.y - from.y) * (x - from.x)) / reach
  if (way.some((point) => off(point) > most)) return null
  const [start, end] = [placeOf(from), placeOf(to)]
  const [across, down] = [Math.abs(end.column - start.column), Math.abs(end.row - start.row)]
  const isFlat = down <= across * ALMOST_STRAIGHT
  const isUpright = across <= down * ALMOST_STRAIGHT
  return {
    shape: Shape.Line,
    from: start,
    to: { row: isFlat ? start.row : end.row, column: isUpright ? start.column : end.column },
  }
}

function roundMeant(way: readonly HandPoint[], length: number, dotSize: number): Meant | null {
  const all = rimAround(way)
  const [width, height] = [all.right - all.left, all.bottom - all.top]
  if (Math.min(width, height) < Math.max(SMALLEST_SHAPE.dots - 1, SMALLEST_SHAPE.screen / dotSize)) return null
  if (distance(way[0], way[way.length - 1]) > GAP * Math.min(width, height)) return null
  if (Math.abs(Math.abs(turnsAround(way, all)) - 1) > 0.15) return null
  const box = boxFit(way, all)
  const circle = circleFit(way, all)
  const isBox =
    fits(box, BOX_OFF) && hasCorners(way, box.rim) && isOnce(length, 2 * (width + height)) && isClearer(box, circle)
  const isCircle =
    fits(circle, CIRCLE_OFF) && !hasTip(way, all) && isOnce(length, rimLength(width, height)) && isClearer(circle, box)
  if (isBox) return { shape: Shape.Box, ...cornersOf(box.rim) }
  return isCircle ? { shape: Shape.Circle, ...cornersOf(circle.rim) } : null
}

interface Fit {
  readonly rim: Rim
  readonly mean: number
  readonly most: number
}

const fits = ({ mean, most }: Fit, off: { mean: number; most: number }) => mean <= off.mean && most <= off.most
const isClearer = (one: Fit, other: Fit) => one.mean * CLEARER <= other.mean
const isOnce = (length: number, rim: number) => length >= rim * ROUND.least && length <= rim * ROUND.most

/** Each side goes where most of the stroke beside it lies, not where the hand slipped the farthest. */
function boxFit(way: readonly HandPoint[], all: Rim): Fit {
  const { x, y, a, b } = middleOf(all)
  const sides: Record<keyof Rim, number[]> = { left: [], top: [], right: [], bottom: [] }
  for (const point of way) {
    const [across, down] = [(point.x - x) / a, (point.y - y) / b]
    if (Math.abs(across) > Math.abs(down)) sides[across < 0 ? 'left' : 'right'].push(point.x)
    else sides[down < 0 ? 'top' : 'bottom'].push(point.y)
  }
  const rim = {
    left: middleValue(sides.left, all.left),
    top: middleValue(sides.top, all.top),
    right: middleValue(sides.right, all.right),
    bottom: middleValue(sides.bottom, all.bottom),
  }
  const at = middleOf(rim)
  return fitOf(rim, way, (point) =>
    Math.abs(Math.max(Math.abs(point.x - at.x) / at.a, Math.abs(point.y - at.y) / at.b) - 1),
  )
}

function circleFit(way: readonly HandPoint[], all: Rim): Fit {
  const { x, y, a, b } = middleOf(all)
  const away = (point: HandPoint) => Math.hypot((point.x - x) / a, (point.y - y) / b)
  const usual = way.reduce((sum, point) => sum + away(point), 0) / way.length
  const rim = { left: x - a * usual, top: y - b * usual, right: x + a * usual, bottom: y + b * usual }
  return fitOf(rim, way, (point) => Math.abs(away(point) / usual - 1))
}

function fitOf(rim: Rim, way: readonly HandPoint[], offAt: (point: HandPoint) => number): Fit {
  const off = way.map(offAt)
  return {
    rim,
    mean: off.reduce((sum, one) => sum + one, 0) / off.length,
    most: off.sort((one, two) => one - two)[Math.floor(off.length * WORST)],
  }
}

/** Whether the hand was near each of the four corners: a circle and an egg leave them out. */
function hasCorners(way: readonly HandPoint[], rim: Rim): boolean {
  const { a, b } = middleOf(rim)
  return [rim.left, rim.right].every((x) =>
    [rim.top, rim.bottom].every((y) => way.some((point) => Math.hypot((point.x - x) / a, (point.y - y) / b) < 0.25)),
  )
}

/** Whether the hand turned at once somewhere, as at the tip of a leaf: in a circle it goes round all the time. */
function hasTip(way: readonly HandPoint[], all: Rim): boolean {
  const { a, b } = middleOf(all)
  const headings = way.slice(TURN).map((point, i) => Math.atan2((point.y - way[i].y) / b, (point.x - way[i].x) / a))
  return headings.slice(TURN).some((heading, i) => Math.cos(heading - headings[i]) < SHARPEST)
}

/** How often the hand went round the middle. */
function turnsAround(way: readonly HandPoint[], all: Rim): number {
  const { x, y } = middleOf(all)
  const angles = way.map((point) => Math.atan2(point.y - y, point.x - x))
  const turned = angles.slice(1).reduce((sum, angle, i) => {
    const by = angle - angles[i]
    return sum + by - 2 * Math.PI * Math.round(by / (2 * Math.PI))
  }, 0)
  return turned / (2 * Math.PI)
}

function cornersOf({ left, top, right, bottom }: Rim): HandMove {
  const from = placeOf({ x: left, y: top })
  const to = placeOf({ x: right, y: bottom })
  const [width, height] = [to.column - from.column + 1, to.row - from.row + 1]
  const isEven = Math.abs(width - height) <= Math.max(1, ALMOST_EVEN * Math.max(width, height))
  if (!isEven) return { from, to }
  const side = Math.round((width + height) / 2) - 1
  return { from, to: { row: from.row + side, column: from.column + side } }
}

/** As many points as {@link SAMPLES}, equally far from each other: a slow hand leaves more of them in one place. */
function evenlyAlong(points: readonly HandPoint[], length: number): HandPoint[] {
  const way: HandPoint[] = []
  let passed = 0
  let at = 1
  for (let i = 0; i < SAMPLES; i++) {
    const wanted = (length * i) / (SAMPLES - 1)
    while (at < points.length - 1 && passed + distance(points[at - 1], points[at]) < wanted) {
      passed += distance(points[at - 1], points[at])
      at++
    }
    const [from, to] = [points[at - 1], points[at]]
    const share = Math.min(1, (wanted - passed) / (distance(from, to) || 1))
    way.push({ x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share })
  }
  return way
}

const placeOf = ({ x, y }: HandPoint): Place => ({ row: Math.floor(y), column: Math.floor(x) })
const distance = (one: HandPoint, other: HandPoint) => Math.hypot(one.x - other.x, one.y - other.y)
const lengthOf = (points: readonly HandPoint[]) =>
  points.slice(1).reduce((sum, point, i) => sum + distance(points[i], point), 0)
const middleValue = (values: readonly number[], other: number) =>
  values.length > 0 ? [...values].sort((one, two) => one - two)[values.length >> 1] : other

function rimAround(way: readonly HandPoint[]): Rim {
  const [xs, ys] = [way.map(({ x }) => x), way.map(({ y }) => y)]
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) }
}

function middleOf({ left, top, right, bottom }: Rim) {
  return { x: (left + right) / 2, y: (top + bottom) / 2, a: (right - left) / 2, b: (bottom - top) / 2 }
}

/** Of an ellipse, after Ramanujan. */
function rimLength(width: number, height: number): number {
  const [a, b] = [width / 2, height / 2]
  return Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)))
}
