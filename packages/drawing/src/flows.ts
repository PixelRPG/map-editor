import { type Colour, lightnessOf } from './colour.ts'
import { isDeepWater, isLava, isWater } from './colour-kinds.ts'
import { CLEAR, type Drawing, sizeOf } from './drawing.ts'
import { Legend } from './edits.ts'
import { glows } from './flickers.ts'
import { type Movement, stepsOf } from './movement.ts'
import { commonest, type Dot, dotsOf, letterAt, lettersThat, patchesOf, withPixels } from './pixel-map.ts'

/** A mark falls by about so many pixels at each step. */
const FALL_PX = 8
const [FEWEST_STEPS, MOST_STEPS] = [4, 8]

/** What can flow. */
interface Liquid {
  /** With its light and its shadows. */
  isPart(colour: Colour): boolean
  /** What most of it is made of. */
  isMost(colour: Colour): boolean
  readonly glint: Colour
  /** How many times as long as with water each step stays. */
  readonly slower: number
}

const WATER: Liquid = { isPart: isWater, isMost: isDeepWater, glint: '#ffffffa0', slower: 1 }
const LAVA: Liquid = { isPart: isLava, isMost: isLava, glint: '#ffe69cc0', slower: 2 }

/** The letter most of a liquid has; `null` where there is none of it. */
function baseOf(drawing: Drawing, { isPart, isMost }: Liquid): string | null {
  const [isOfIt, isBase] = [lettersThat(drawing, isPart), lettersThat(drawing, isMost)]
  return commonest(dotsOf(drawing).flatMap(({ letter }) => (isOfIt.has(letter) && isBase.has(letter) ? [letter] : [])))
}

/** Whether there is water in it, and not only colours lava may have. */
export const hasWater = (drawing: Drawing): boolean => baseOf(drawing, WATER) !== null

/**
 * Water, by the light marks on it. Marks that lie are on still water and glide to and fro a little. Marks that
 * stand fall, and come in again at the top: so tiles below each other go on into one another. Water without
 * any mark gets a glint. `null` where there is no water: blue cloth, a window and a blue light are none.
 * Without water, what is red and orange flows as lava does, half as fast.
 */
export function flows(drawing: Drawing): Movement | null {
  const liquid = hasWater(drawing) ? WATER : LAVA
  const base = baseOf(drawing, liquid)
  if (base === null || glows(drawing)) return null
  const movement = flowing(drawing, liquid, base)
  return movement && { ...movement, steps: movement.steps.map((one) => ({ ...one, beats: one.beats * liquid.slower })) }
}

function flowing(drawing: Drawing, { isPart, glint }: Liquid, base: string): Movement | null {
  const { colours } = drawing
  const isWet = lettersThat(drawing, isPart)
  const water = dotsOf(drawing).filter(({ letter }) => isWet.has(letter))
  const isLighter = lettersThat(drawing, (colour) => lightnessOf(colour) > lightnessOf(colours[base]) + 6)
  const lighter = water.filter(({ letter }) => isLighter.has(letter))
  const patches = patchesOf(lighter)
  // What no water lies beside is a drop in the air or the edge of something.
  const marks = patches.filter((patch) => patch.filter(isInWater).length * 2 >= patch.length)
  if (marks.length === 0)
    return glinting(
      drawing,
      water.filter(({ letter }) => letter === base),
      glint,
    )
  const drops = patches
    .filter((patch) => patch.length <= 2)
    .filter((patch) => patch.every(({ x, y }) => [-1, 1].every((by) => letterAt(drawing, x + by, y) === CLEAR)))
    .flat()
  const standing = marks.filter((patch) => extent(patch, 'y') > extent(patch, 'x')).length
  return standing * 2 > marks.length
    ? falling(drawing, marks.flat(), base)
    : gliding(drawing, marks.flat(), drops, base)

  function isInWater({ x, y }: Dot): boolean {
    return [-1, 1].some((by) => letterAt(drawing, x + by, y) === base || letterAt(drawing, x, y + by) === base)
  }
}

const extent = (patch: readonly Dot[], along: 'x' | 'y'): number =>
  Math.max(...patch.map((dot) => dot[along])) - Math.min(...patch.map((dot) => dot[along])) + 1

/** The marks elsewhere. Where there is no water for one, it is not seen. */
function withMarks(drawing: Drawing, marks: readonly Dot[], base: string, to: (dot: Dot) => Dot): Drawing {
  const bed = withPixels(
    drawing,
    marks.map((dot) => ({ ...dot, letter: base })),
  )
  return withPixels(
    bed,
    marks.map(to).filter(({ x, y }) => letterAt(bed, x, y) === base),
  )
}

function gliding(drawing: Drawing, marks: readonly Dot[], drops: readonly Dot[], base: string): Movement {
  const glided = (by: number) => withMarks(drawing, marks, base, (dot) => ({ ...dot, x: dot.x + by }))
  if (drops.length === 0) {
    return { pictures: [glided(1), glided(2)], steps: stepsOf([0, 4], [1, 2], [2, 4], [1, 2]) }
  }
  // Drops one above the other have a gap between them: a pixel down and back looks like falling.
  const pictures = [fallen(drawing, drops), glided(1), fallen(glided(1), drops)]
  const round = [0, 1, 0, 1, 0, 1, 2, 3, 2, 3, 2, 3]
  return { pictures, steps: stepsOf(...round.map((picture) => [picture, 1] as const)) }
}

/** Drops in the air a pixel lower, as long as there is air. */
function fallen(drawing: Drawing, drops: readonly Dot[]): Drawing {
  const air = withPixels(
    drawing,
    drops.map((dot) => ({ ...dot, letter: CLEAR })),
  )
  return withPixels(
    air,
    drops.map((dot) => ({ ...dot, y: dot.y + 1 })).filter(({ x, y }) => letterAt(air, x, y) === CLEAR),
  )
}

function falling(drawing: Drawing, marks: readonly Dot[], base: string): Movement {
  const isMark = new Set(marks.map(({ x, y }) => `${x},${y}`))
  const isWet = (x: number, y: number) => isMark.has(`${x},${y}`) || letterAt(drawing, x, y) === base
  /** From where to where the water of a mark goes without a break. */
  const runOf = ({ x, y }: Dot) => {
    let [top, end] = [y, y + 1]
    while (isWet(x, top - 1)) top--
    while (isWet(x, end)) end++
    return { top, length: end - top }
  }
  const runs = new Map(marks.map((dot) => [dot, runOf(dot)]))
  const longest = Math.max(...[...runs.values()].map(({ length }) => length))
  const count = Math.min(MOST_STEPS, Math.max(FEWEST_STEPS, Math.ceil(longest / FALL_PX)))
  const pictures = Array.from({ length: count - 1 }, (_, i) =>
    withMarks(drawing, marks, base, (dot) => {
      const { top, length } = runs.get(dot) ?? runOf(dot)
      const by = Math.round(((i + 1) * length) / count)
      return { ...dot, y: top + ((dot.y - top + by) % length) }
    }),
  )
  return { pictures, steps: stepsOf(...[0, ...pictures].map((_, i) => [i, 1] as const)) }
}

/** A light comes and goes in the middle of water that has none. */
function glinting(drawing: Drawing, water: readonly Dot[], light: Colour): Movement | null {
  const rows = new Map<number, number[]>()
  for (const { x, y } of water) rows.set(y, [...(rows.get(y) ?? []), x])
  const { width } = sizeOf(drawing)
  const wide = [...rows].filter(([, xs]) => xs.length >= Math.min(6, width))
  const middle = wide[Math.floor(wide.length / 2)]
  if (!middle) return null
  const [y, xs] = middle
  const at = xs[Math.floor(xs.length / 3)]
  const legend = new Legend(drawing.colours)
  const letter = legend.letterOf(light)
  const lit = { ...drawing, colours: legend.colours }
  const pictures = [
    [1, 2],
    [0, 1, 2, 3],
    [2, 3, 4, 5],
  ].map((places) => {
    const glint = places.map((by) => at + by).filter((x) => xs.includes(x))
    return withPixels(
      lit,
      glint.map((x) => ({ x, y, letter })),
    )
  })
  return { pictures, steps: stepsOf([0, 10], [1, 1], [2, 2], [3, 2]) }
}
