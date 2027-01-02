import { isGreen, isOutline } from './colour-kinds.ts'
import { CLEAR, type Drawing } from './drawing.ts'
import { commonest, type Dot, letterAt, patchesOf, withPixels } from './pixel-map.ts'
import type { Beat } from './wind.ts'

const LARGEST_SPOT = 12
/** What is smaller is a loop or a button on something green. */
const LEAST_FLOWER = 8

const SIDES = [
  [0, -1],
  [-1, 0],
  [1, 0],
  [0, 1],
] as const

/** Something in front of leaves that moves a pixel aside: a light, a flower in a tub, one among its leaves. */
export interface Spot {
  readonly dots: readonly Dot[]
  readonly x: 1 | -1
  readonly beats: readonly Beat[]
}

/** Two spots beside each other do not move in one beat. */
const BEATS: readonly (readonly Beat[])[] = [
  ['bows', 'leans', 'furthest'],
  ['leans', 'furthest', 'turns'],
]

const spotOf = (dots: readonly Dot[], x: 1 | -1, at: number): Spot => ({ dots, x, beats: BEATS[at % BEATS.length] })
const keysOf = (dots: readonly Dot[]) => new Set(dots.map(({ x, y }) => `${x},${y}`))

/** Lights between leaves, flowers in a tub: what lies on the commonest green and has some of it beside it. */
export function spotsOf(dots: readonly Dot[], drawing: Drawing): Spot[] {
  const { colours } = drawing
  const isLeaf = (letter: string) => isGreen(colours[letter]) && !isOutline(colours[letter])
  const leaf = commonest(dots.flatMap(({ letter }) => (isLeaf(letter) ? [letter] : [])))
  if (!leaf) return []
  const on = dots.filter(({ letter }) => letter !== leaf && !isOutline(colours[letter]))
  const [lights, flowers] = [true, false].map((is) => on.filter(({ letter }) => isGreen(colours[letter]) === is))
  const flowerPatches = patchesOf(flowers)
  return [...flowerPatches, ...patchesOf(lights)].flatMap((spot, at) => {
    const own = keysOf(spot)
    const isOnLeaves = (by: number) =>
      spot.every(({ x, y }) => own.has(`${x + by},${y}`) || letterAt(drawing, x + by, y) === leaf)
    // A light edge is no light: the plant would lose it.
    const isEdge =
      at >= flowerPatches.length &&
      spot.some((dot) => SIDES.some(([x, y]) => letterAt(drawing, dot.x + x, dot.y + y) === CLEAR))
    const by = spot.length <= LARGEST_SPOT && !isEdge ? ([1, -1] as const).find(isOnLeaves) : undefined
    return by === undefined ? [] : [spotOf(spot, by, at)]
  })
}

/** Flowers that stand before their leaves and look out above them, where none of them has a stalk of its own. */
export function flowersBefore(dots: readonly Dot[], drawing: Drawing): Spot[] {
  const isLeaf = ({ letter }: Dot) => isGreen(drawing.colours[letter])
  const highest = Math.min(...dots.filter(isLeaf).map(({ y }) => y))
  const width = drawing.rows[0]?.length ?? 0
  return patchesOf(dots.filter((dot) => !isLeaf(dot))).flatMap((flower, at) => {
    const by = ([1, -1] as const).find((way) => flower.every(({ x }) => x + way >= 0 && x + way < width))
    return by && flower.length >= LEAST_FLOWER && flower.some(({ y }) => y < highest) ? [spotOf(flower, by, at)] : []
  })
}

export const withSpots = (drawing: Drawing, spots: readonly Spot[], beat: Beat): Drawing =>
  spots.filter(({ beats }) => beats.includes(beat)).reduce(aside, drawing)

/** What it covers on one side comes out on the other, as behind something that goes past. */
function aside(drawing: Drawing, { dots, x: by }: Spot): Drawing {
  const own = keysOf(dots)
  const ends = dots.filter(({ x, y }) => !own.has(`${x + by},${y}`))
  const behind = ends.map(({ x, y }) => {
    const from = { y, letter: letterAt(drawing, x + by, y) }
    let start = x
    while (own.has(`${start - by},${y}`)) start -= by
    return { ...from, x: start }
  })
  const isFree = behind.every(({ letter }) => letter === CLEAR || isGreen(drawing.colours[letter]))
  return isFree ? withPixels(drawing, [...behind, ...dots.map((dot) => ({ ...dot, x: dot.x + by }))]) : drawing
}
