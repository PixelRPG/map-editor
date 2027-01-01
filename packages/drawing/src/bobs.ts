import { CLEAR, type Drawing, sizeOf } from './drawing.ts'
import { type Movement, stepsOf } from './movement.ts'
import { type Dot, dotsOf, letterAt, patchesOf, withPixels } from './pixel-map.ts'

/** Where something that floats is after each step, from where it was drawn. */
const ROUND = [
  { x: 0, y: 0 },
  { x: 1, y: -1 },
  { x: 0, y: -2 },
  { x: -1, y: -1 },
] as const

/** What floats: one thing goes up and down, several fly about, each a little behind the other. `null` where nothing has room. */
export function bobs(drawing: Drawing): Movement | null {
  const things = patchesOf(dotsOf(drawing))
  if (things.length < 2) {
    const by = [-1, 1].find((one) => things.length > 0 && hasRoom(drawing, things[0], { x: 0, y: one }))
    if (by === undefined) return null
    return { pictures: [moved(drawing, things, () => ({ x: 0, y: by }))], steps: stepsOf([0, 3], [1, 3]) }
  }
  const pictures = [1, 2, 3].map((step) =>
    moved(drawing, things, (thing, i) => {
      const [from, to] = [ROUND[i % ROUND.length], ROUND[(i + step) % ROUND.length]]
      const by = { x: to.x - from.x, y: to.y - from.y }
      return hasRoom(drawing, thing, by) ? by : ROUND[0]
    }),
  )
  return { pictures, steps: stepsOf([0, 2], [1, 2], [2, 2], [3, 2]) }
}

function hasRoom(drawing: Drawing, thing: readonly Dot[], by: { readonly x: number; readonly y: number }): boolean {
  const { width, height } = sizeOf(drawing)
  const own = new Set(thing.map(({ x, y }) => `${x},${y}`))
  return thing.every(({ x: wasX, y: wasY }) => {
    const [x, y] = [wasX + by.x, wasY + by.y]
    const isInside = x >= 0 && y >= 0 && x < width && y < height
    return isInside && (own.has(`${x},${y}`) || letterAt(drawing, x, y) === CLEAR)
  })
}

function moved(
  drawing: Drawing,
  things: readonly (readonly Dot[])[],
  way: (thing: readonly Dot[], index: number) => { readonly x: number; readonly y: number },
): Drawing {
  const there = things.flatMap((thing, i) => {
    const by = way(thing, i)
    return thing.map((dot) => ({ ...dot, x: dot.x + by.x, y: dot.y + by.y }))
  })
  return withPixels(drawing, [...things.flat().map((dot) => ({ ...dot, letter: CLEAR })), ...there])
}
