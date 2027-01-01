import type { Colour } from './colour.ts'
import { isGreen, isOutline } from './colour-kinds.ts'
import { CLEAR, type Drawing, sizeOf } from './drawing.ts'
import { type Movement, stepsOf } from './movement.ts'
import { commonest, type Dot, dotsOf, letterAt, patchesOf, withPixels } from './pixel-map.ts'

/** How far each pixel of something goes at one step. */
type Bend = (dot: Dot) => { readonly x: number; readonly y: number }

/** Something that moves by itself: a flower of a meadow, a blade of grass, a light between leaves. */
interface Swaying {
  readonly dots: readonly Dot[]
  /** What is seen where it was; nothing unless said. */
  readonly under?: string
  /** A little, as far as it goes, and a little the other way. */
  readonly bends: readonly [Bend, Bend, Bend]
}

const ASIDE = { x: 0, y: 0 }
const stays: Bend = () => ASIDE

/** From here on a stem bends in two places. */
const TALL = 22
/** A plant that is nowhere thinner than this share of its widest row has no stem one sees. */
const BUSHY = 0.6
const LARGEST_SPOT = 12
/** What has less is no plant: a coin, a candlestick. */
const LEAST_GREEN = 0.28
/** Cloth, a box or a book: most of its edge goes straight down, and nothing is open in it. */
const STRAIGHT = 0.74
/** A blade of grass is straight as well. */
const LARGE = 40
/** So much of one side of the picture, and it goes on beyond it. */
const WHOLE_SIDE = 0.9

/** Still for a while, then a gust. All equally long, so that the wind goes over a meadow evenly. */
const GUST = [0, 0, 0, 0, 0, 0, 1, 2, 1, 0, 3, 0]
const GUST_BEATS = 2

/**
 * As in the wind. Everything that stands by itself bends by itself where its head is fixed, and the head stays
 * whole. What is not green at the foot is a pot or a trunk and stays where it is. What has no stem keeps its
 * shape, and the spots on it move. Nothing leaves the picture. `null` where nothing can move, and where nothing grows.
 */
export function sways(drawing: Drawing): Movement | null {
  const drawn = dotsOf(drawing)
  if (isLaidOut(drawn, drawing)) return null
  const growing = patchesOf(drawn).filter((patch) => !isMade(patch))
  // Its dark edge says nothing about what a thing is.
  const body = growing.flat().filter(({ letter }) => !isOutline(drawing.colours[letter]))
  const leaves = body.filter(({ letter }) => isGreen(drawing.colours[letter]))
  if (leaves.length === 0 || leaves.length < body.length * LEAST_GREEN) return null
  const all = growing.flatMap((patch) => swayingIn(patch, drawing))
  if (all.length === 0) return null
  return {
    pictures: [0, 1, 2].map((step) => bent(drawing, all, step)),
    steps: stepsOf(...GUST.map((p) => [p, GUST_BEATS] as const)),
  }
}

/** Whether it is a ground, its rim, or cloth on a rod: it covers a whole side of its picture. */
function isLaidOut(drawn: readonly Dot[], drawing: Drawing): boolean {
  const { width, height } = sizeOf(drawing)
  const covers = (isThere: (dot: Dot) => boolean, length: number) => drawn.filter(isThere).length >= length * WHOLE_SIDE
  return (
    covers(({ x }) => x === 0, height) ||
    covers(({ x }) => x === width - 1, height) ||
    covers(({ y }) => y === 0, width) ||
    covers(({ y }) => y === height - 1, width)
  )
}

/** Whether somebody made it: nothing large that grows has edges as straight as a banner or a shelf. */
function isMade(patch: readonly Dot[]): boolean {
  const rows = [...Map.groupBy(patch, ({ y }) => y)]
    .sort(([a], [b]) => a - b)
    .map(([, row]) => {
      const xs = row.map(({ x }) => x)
      return { left: Math.min(...xs), right: Math.max(...xs), count: xs.length }
    })
  const isFull = rows.every(({ left, right, count }) => count === right - left + 1)
  const widest = Math.max(...rows.map(({ count }) => count))
  const edges = rows.slice(1).flatMap(({ left, right, count }, i) =>
    [left === rows[i].left, right === rows[i].right]
      // A stem is straight as well, and says nothing about the rest.
      .filter((isStraight) => !isStraight || count * 3 >= widest),
  )
  return (
    patch.length >= LARGE &&
    isFull &&
    edges.length > 0 &&
    edges.filter((isStraight) => isStraight).length >= edges.length * STRAIGHT
  )
}

function swayingIn(patch: readonly Dot[], drawing: Drawing): Swaying[] {
  const isHanging = hangs(patch, drawing)
  const ground = Math.max(...patch.map(({ y }) => y))
  const foot = isHanging ? 0 : footOf(patch, drawing, ground)
  // From the head to the foot, whichever is above.
  const end = isHanging ? ground : Math.min(...patch.map(({ y }) => y))
  const down = isHanging ? -1 : 1
  const height = Math.abs(foot - end) + 1
  if (height < 3) return []
  const dots = patch.filter(({ y }) => y <= Math.max(foot, end))
  const widths = Array.from({ length: height }, (_, i) => dots.filter(({ y }) => y === end + i * down).length)
  const lastOfHead = dots.reduce(
    (row, dot) => (isGreen(drawing.colours[dot.letter]) ? row : Math.max(row, (dot.y - end) * down)),
    0,
  )
  const neck = neckOf(widths, lastOfHead + 1)
  const isBushy = !isHanging && (foot < ground || widths[neck] > Math.max(...widths) * BUSHY)
  const spots = isBushy ? spotsOf(dots, drawing) : []
  if (spots.length > 0 || foot < ground) return isHanging ? leaning() : spots
  return leaning()

  function leaning(): Swaying[] {
    const rowOf = ({ y }: Dot) => (y - end) * down
    const middle = Math.floor((neck + height) / 2)
    const little =
      (by: number): Bend =>
      (dot) => ({ x: rowOf(dot) <= neck ? by : 0, y: 0 })
    const far =
      (by: number): Bend =>
      (dot) => {
        const row = rowOf(dot)
        return { x: row <= neck ? (height >= TALL ? 2 * by : by) : row <= middle ? by : 0, y: 0 }
      }
    const fits = (bend: Bend) => isFree(dots, bend, drawing)
    const by = [1, -1].find((one) => fits(little(one)))
    if (by === undefined) return isHanging ? [] : nodding(dots, end + neck, drawing)
    const most = fits(far(by)) ? far(by) : little(by)
    return [{ dots, bends: [little(by), most, fits(little(-by)) ? little(-by) : stays] }]
  }
}

/** A vine: its green begins at the upper edge and ends in the air. */
function hangs(patch: readonly Dot[], drawing: Drawing): boolean {
  const above = patch.filter(({ y }) => y === 0)
  const isInAir = Math.max(...patch.map(({ y }) => y)) < sizeOf(drawing).height - 1
  return isInAir && above.length > 0 && above.every(({ letter }) => isGreen(drawing.colours[letter]))
}

/** The last row of what grows: above the pot, the trunk or the vase it stands in. */
function footOf(patch: readonly Dot[], { colours }: Drawing, ground: number): number {
  const leaves = patch.filter(({ letter }) => isLeaf(colours[letter]))
  const lowest = Math.max(...leaves.map(({ y }) => y))
  return leaves.length > 0 && ground - lowest >= 3 ? lowest : ground
}

const isLeaf = (colour: Colour) => isGreen(colour) && !isOutline(colour)

/** Where the head is fixed: counted from the head, the first of the thinnest rows below its flower. */
function neckOf(widths: readonly number[], below: number): number {
  const from = Math.min(Math.max(Math.round(widths.length * 0.3), below), widths.length - 2)
  const stem = widths.slice(from, -1)
  return from + stem.indexOf(Math.min(...stem))
}

/** Whether nothing of it leaves the picture or covers something else. */
function isFree(dots: readonly Dot[], bend: Bend, drawing: Drawing): boolean {
  const { width, height } = sizeOf(drawing)
  const own = new Set(dots.map(({ x, y }) => `${x},${y}`))
  return dots.every((dot) => {
    const by = bend(dot)
    const [x, y] = [dot.x + by.x, dot.y + by.y]
    const isInside = x >= 0 && y >= 0 && x < width && y < height
    return isInside && (own.has(`${x},${y}`) || letterAt(drawing, x, y) === CLEAR)
  })
}

/**
 * A head as wide as its picture has no room beside it. It goes down by a pixel, and then its upper part, which
 * is narrower, turns a little.
 */
function nodding(dots: readonly Dot[], bendAt: number, drawing: Drawing): Swaying[] {
  const { width } = sizeOf(drawing)
  const head = dots.filter(({ y }) => y < bendAt)
  const widest = Math.min(...head.filter(({ x }) => x === 0 || x === width - 1).map(({ y }) => y))
  const down: Bend = ({ y }) => ({ x: 0, y: y < bendAt ? 1 : 0 })
  const turned: Bend = ({ y }) => ({ x: y < widest ? 1 : 0, y: y < bendAt ? 1 : 0 })
  if (head.length === 0 || !isFree(dots, down, drawing)) return []
  return [{ dots, bends: [down, isFree(dots, turned, drawing) ? turned : down, stays] }]
}

/** Lights between leaves, flowers in a tub: what lies on the commonest green and has some of it beside it. */
function spotsOf(dots: readonly Dot[], drawing: Drawing): Swaying[] {
  const { colours } = drawing
  const leaf = commonest(dots.flatMap(({ letter }) => (isLeaf(colours[letter]) ? [letter] : [])))
  if (!leaf) return []
  const on = dots.filter(({ letter }) => letter !== leaf && !isOutline(colours[letter]))
  const [lights, flowers] = [true, false].map((is) => on.filter(({ letter }) => isGreen(colours[letter]) === is))
  return [...patchesOf(flowers), ...patchesOf(lights)].flatMap((spot) => {
    const own = new Set(spot.map(({ x, y }) => `${x},${y}`))
    const isOnLeaves = (by: number) =>
      spot.every(({ x, y }) => own.has(`${x + by},${y}`) || letterAt(drawing, x + by, y) === leaf)
    const by = spot.length <= LARGEST_SPOT ? [1, -1].find(isOnLeaves) : undefined
    if (by === undefined) return []
    const aside: Bend = () => ({ x: by, y: 0 })
    return [{ dots: spot, under: leaf, bends: [aside, aside, stays] as const }]
  })
}

/** The picture at one step of the gust. What moved lies over what stayed, as a head does over its stem. */
function bent(drawing: Drawing, all: readonly Swaying[], step: number): Drawing {
  const gone = all.flatMap(({ dots, under = CLEAR }) => dots.map((dot) => ({ ...dot, letter: under })))
  const there = all.flatMap(({ dots, bends }) =>
    dots.map((dot) => {
      const { x, y } = bends[step](dot)
      return { isMoved: x !== 0 || y !== 0, dot: { ...dot, x: dot.x + x, y: dot.y + y } }
    }),
  )
  const [stayed, moved] = [false, true].map((is) => there.filter(({ isMoved }) => isMoved === is).map(({ dot }) => dot))
  return withPixels(drawing, [...gone, ...stayed, ...moved])
}
