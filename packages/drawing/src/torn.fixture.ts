import { isGreen, isOutline } from './colour-kinds.ts'
import type { Drawing } from './drawing.ts'
import { type Dot, dotsOf, letterAt, patchesOf } from './pixel-map.ts'

// What one sees of a plant that is torn, out of its pictures alone: it knows nothing of how they were made.

/** A stem of so many pixels may bend between two rows. Anything wider would break there. */
const MAY_BEND = 3
/** What is smaller is a light or a berry. */
const LEAST_HEAD = 8
const NEAR = [0, -1, 1].flatMap((y) => [0, -1, 1].map((x) => ({ x, y })))

/** Whether all of `dots` are there in `step`, that much further on. */
const isThere = (dots: readonly Dot[], step: Drawing, by: { readonly x: number; readonly y: number }) =>
  dots.every(({ x, y, letter }) => letterAt(step, x + by.x, y + by.y) === letter)

const edgeOf = (drawing: Drawing) => dotsOf(drawing).filter(({ letter }) => isOutline(drawing.colours[letter])).length

/** The flowers and brown heads in it that are not rooted, as a pot is. */
function headsOf(drawing: Drawing): Dot[][] {
  const dots = dotsOf(drawing)
  const ground = Math.max(...dots.map(({ y }) => y))
  const heads = patchesOf(dots.filter(({ letter }) => !isGreen(drawing.colours[letter])))
  return heads.filter((head) => head.length >= LEAST_HEAD && head.every(({ y }) => y < ground))
}

/** What lies side by side in each row. */
function runsOf(drawing: Drawing): Dot[][] {
  return drawing.rows.flatMap((_, y) => patchesOf(dotsOf(drawing).filter((dot) => dot.y === y)))
}

/** In words what is wrong with a `step` of `drawing`; empty where it is still the same plant. */
export function tornIn(drawing: Drawing, step: Drawing): string[] {
  const less = edgeOf(step) - edgeOf(drawing)
  const heads = headsOf(drawing).filter((head) => !NEAR.some((by) => isThere(head, step, by)))
  const runs = runsOf(drawing)
    .filter((run) => run.length > MAY_BEND)
    .map((run) => ({ run, ways: [0, -1, 1].filter((x) => isThere(run, step, { x, y: 0 })) }))
    // A row in which something moves by itself says nothing of where the row went.
    .filter(({ ways }) => ways.length > 0)
  // Only to the side: leaves have rows that are alike, and up or down says nothing of them.
  const cuts = runs.flatMap(({ run, ways }) =>
    runs.filter((below) => {
      if (below.run[0].y !== run[0].y + 1) return false
      const joined = run.filter(({ x }) => below.run.some((dot) => dot.x === x)).length
      return joined > MAY_BEND && !ways.some((way) => below.ways.includes(way))
    }),
  )
  return [
    ...(less === 0 ? [] : [`${less} of its edge`]),
    ...heads.map(([{ x, y }]) => `the head at ${x}, ${y} is in pieces`),
    ...cuts.map(({ run }) => `cut above row ${run[0].y}`),
  ]
}
