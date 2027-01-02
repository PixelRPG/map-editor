import type { Colour } from './colour.ts'
import { isGreen, isOutline } from './colour-kinds.ts'
import { type Drawing, sizeOf } from './drawing.ts'
import type { Movement } from './movement.ts'
import { type Dot, dotsOf, patchesOf } from './pixel-map.ts'
import { bladesOf, flowerOf } from './plant.ts'
import { bladesMove, flowerMoves, type Moving, placed } from './sway-poses.ts'
import { flowersBefore, type Spot, spotsOf, withSpots } from './sway-spots.ts'
import { GUST, GUST_STEPS } from './wind.ts'

/** What has less is no plant: a coin, a candlestick. */
const LEAST_GREEN = 0.28
/** Cloth, a box or a book: most of its edge goes straight down, and nothing is open in it. */
const STRAIGHT = 0.74
/** A blade of grass is straight as well. */
const LARGE = 40
/** So much of one side of the picture, and it goes on beyond it. */
const WHOLE_SIDE = 0.9

/**
 * As in the wind, from below to the top: leaves, stem, head. **A head is one piece and never tears**, and what is not
 * thin does not bend, so a tree only moves the spots on it, and a thick cactus stands. What is not green at the foot
 * is a pot or a trunk and stays where it is. Nothing leaves the picture. `null` where nothing can move, and where
 * nothing grows.
 */
export function sways(drawing: Drawing): Movement | null {
  const drawn = dotsOf(drawing)
  if (isLaidOut(drawn, drawing)) return null
  const growing = patchesOf(drawn).filter((patch) => !isMade(patch))
  // Its dark edge says nothing about what a thing is.
  const body = growing.flat().filter(({ letter }) => !isOutline(drawing.colours[letter]))
  const leaves = body.filter(({ letter }) => isGreen(drawing.colours[letter]))
  if (leaves.length === 0 || leaves.length < body.length * LEAST_GREEN) return null
  const parts = growing.map((patch) => partsOf(patch, drawing))
  const [moving, spots] = [parts.flatMap((one) => one.moving), parts.flatMap((one) => one.spots)]
  if (moving.length === 0 && spots.length === 0) return null
  return {
    pictures: GUST.map((beat) => withSpots(placed(drawing, drawn, moving, beat), spots, beat)),
    steps: GUST_STEPS,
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

interface Parts {
  readonly moving: readonly Moving[]
  readonly spots: readonly Spot[]
}

/** What of a plant moves by itself. */
function partsOf(patch: readonly Dot[], drawing: Drawing): Parts {
  const ground = Math.max(...patch.map(({ y }) => y))
  if (hangs(patch, drawing)) return { moving: bladesMove(bladesOf(patch, drawing, -1), drawing), spots: [] }
  const foot = footOf(patch, drawing, ground)
  const dots = patch.filter(({ y }) => y <= foot)
  const flower = flowerOf(dots, foot, drawing)
  const moving = flower && flowerMoves(flower, drawing)
  if (moving) return { moving: [moving], spots: [] }
  const spots = spotsOf(dots, drawing)
  if (spots.length > 0 || foot < ground) return { moving: [], spots }
  const isRooted = dots.every(({ y, letter }) => y < ground || isGreen(drawing.colours[letter]))
  if (!isRooted) return { moving: [], spots: [] }
  const blades = bladesOf(dots, drawing)
  const inBlades = new Set(blades.flatMap((blade) => blade.dots))
  const others = dots.filter((dot) => !inBlades.has(dot))
  return { moving: bladesMove(blades, drawing), spots: flowersBefore(others, drawing) }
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
