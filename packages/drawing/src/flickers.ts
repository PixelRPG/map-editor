import { colourOfRgba, rgbaOf } from './colour.ts'
import { isEmber, isFlameLight, isGlow, isGreen, isHot, isOutline, isSeeThrough, isSourceOf } from './colour-kinds.ts'
import { CLEAR, type Drawing, sizeOf } from './drawing.ts'
import { type Movement, stepsOf } from './movement.ts'
import { type Dot, dotsOf, letterAt, patchesOf, withPixels } from './pixel-map.ts'

/** How much higher or lower the columns of a large flame are at each step, over and over again across it. */
const TONGUES = [
  [1, -1, 0, 1, 0, -1, 1, 0],
  [0, 1, -1, -1, 1, 0, 0, 1],
  [-1, 0, 1, 0, -1, 1, -1, 0],
]
/** Where the tip of a small flame is at each step. */
const TIPS = [1, 0, -1]
const SMALL_FLAME = 8
/** A light that is there, a little stronger and a little weaker. */
const GLOW = [1.25, 0.8, 1]

/**
 * Fire. A large flame licks up and down, the tip of a small one goes to and fro, and the light around it
 * breathes. A lamp has no flame one sees, so there it is the light alone. `null` where nothing burns.
 */
export function flickers(drawing: Drawing): Movement | null {
  const hasGlow = glows(drawing)
  const flames = flamesOf(drawing).filter((flame) => (hasGlow ? !isInLamp(drawing, flame) : isFire(flame, drawing)))
  if (flames.length === 0) {
    if (!hasGlow) return null
    return { pictures: [glowing(drawing, 1.25), glowing(drawing, 0.8)], steps: stepsOf([0, 4], [1, 3], [0, 2], [2, 3]) }
  }
  const pictures = TONGUES.map((_, step) => {
    const burning = flames.reduce((now, flame, i) => licked(now, flame, (step + i) % TONGUES.length), drawing)
    return glowing(burning, GLOW[step])
  })
  return { pictures, steps: stepsOf([0, 1], [1, 1], [2, 1], [0, 1], [3, 1], [2, 1], [1, 1], [3, 1]) }
}

/** Whether light goes out from something in it. A shadow, a cobweb and a pane let something through as well. */
export function glows(drawing: Drawing): boolean {
  const colours = [...new Set(dotsOf(drawing).map(({ letter }) => drawing.colours[letter]))]
  return colours.some((glow) => isGlow(glow) && colours.some((source) => isSourceOf(source, glow)))
}

/** What is hot, has nothing hot above it, and is small or ends in a tip. A lamp has a flat light, its foot may shine. */
function flamesOf(drawing: Drawing): Dot[][] {
  const drawn = dotsOf(drawing)
  // Yellow and red beside green are flowers.
  if (drawn.some(({ letter }) => isGreen(drawing.colours[letter]))) return []
  const hot = drawn.filter(({ letter }) => isHot(drawing.colours[letter]))
  const patches = patchesOf(hot)
  const sizes = patches.map(({ length }) => length)
  return patches.filter((patch) => {
    const top = Math.min(...patch.map(({ y }) => y))
    const columns = new Set(patch.map(({ x }) => x))
    const isCovered = patches.some(
      (other) => other !== patch && other.length > 2 && other.some(({ x, y }) => columns.has(x) && y < top),
    )
    const widths = rowWidths(patch)
    const isPointed = widths[0] * 2 <= Math.max(...widths)
    // Sparks over a fire go with it.
    const isSpark = patch.length <= 2 && Math.max(...sizes) > SMALL_FLAME
    return !isCovered && !isSpark && (patch.length <= SMALL_FLAME || isPointed)
  })
}

/** Red or orange, up to its tip, with a light in it. Gold is yellow at its edge, and bread is brown all over. */
function isFire(patch: readonly Dot[], drawing: Drawing): boolean {
  const embers = patch.filter(({ letter }) => isEmber(drawing.colours[letter]))
  const light = patch.filter(({ letter }) => isFlameLight(drawing.colours[letter]))
  const top = Math.min(...patch.map(({ y }) => y))
  const isTipRed = patch.every((dot) => dot.y > top || embers.includes(dot))
  return isTipRed && light.length * 10 >= patch.length && embers.length * 4 >= patch.length
}

/** With light around it and an edge over it, what burns is behind glass. */
function isInLamp(drawing: Drawing, flame: readonly Dot[]): boolean {
  const own = new Set(flame.map(({ x, y }) => `${x},${y}`))
  const over = flame.filter(({ x, y }) => !own.has(`${x},${y - 1}`)).map(({ x, y }) => letterAt(drawing, x, y - 1))
  return over.filter((letter) => letter !== CLEAR && isOutline(drawing.colours[letter])).length * 2 >= over.length
}

function rowWidths(patch: readonly Dot[]): number[] {
  const counts = new Map<number, number>()
  for (const { y } of patch) counts.set(y, (counts.get(y) ?? 0) + 1)
  return [...counts].sort(([a], [b]) => a - b).map(([, count]) => count)
}

function licked(drawing: Drawing, flame: readonly Dot[], step: number): Drawing {
  const columns = new Set(flame.map(({ x }) => x)).size
  return columns <= 6 ? leaning(drawing, flame, TIPS[step]) : withTongues(drawing, flame, TONGUES[step])
}

/** The upper half of a small flame, with its edge, a pixel aside; or a pixel lower where it has to be still. */
function leaning(drawing: Drawing, flame: readonly Dot[], by: number): Drawing {
  const ys = flame.map(({ y }) => y)
  const [top, ground] = [Math.min(...ys), Math.max(...ys)]
  const middle = top + Math.floor((ground - top) / 2)
  const [left, right] = [Math.min(...flame.map(({ x }) => x)), Math.max(...flame.map(({ x }) => x))]
  const edge = dotsOf(drawing).filter(
    ({ x, y, letter }) =>
      y <= middle && y >= top - 3 && x >= left - 1 && x <= right + 1 && isOutline(drawing.colours[letter]),
  )
  const tip = [...flame.filter(({ y }) => y <= middle), ...edge]
  const own = new Set(tip.map(({ x, y }) => `${x},${y}`))
  const { width } = sizeOf(drawing)
  const beside = (x: number, y: number) => {
    const letter = letterAt(drawing, x, y)
    return own.has(`${x},${y}`) || letter === CLEAR || isSeeThrough(drawing.colours[letter])
  }
  if (by === 0 || !tip.every(({ x, y }) => x + by >= 0 && x + by < width && beside(x + by, y))) return drawing
  // What was behind it is what is beside it: nothing, or the light around it.
  const gone = tip.map(({ x, y }) => ({ x, y, letter: letterAt(drawing, x - by, y) }))
  const behind = gone.map((dot) => (own.has(`${dot.x - by},${dot.y}`) ? { ...dot, letter: around(dot) } : dot))
  return withPixels(drawing, [...behind, ...tip.map((dot) => ({ ...dot, x: dot.x + by }))])

  function around({ x, y }: Dot): string {
    let at = x
    while (own.has(`${at},${y}`)) at -= by
    const letter = letterAt(drawing, at, y)
    return letter === CLEAR || isSeeThrough(drawing.colours[letter]) ? letter : CLEAR
  }
}

/** Each column a pixel higher or lower; it stays on the ground, and all its colours go along. */
function withTongues(drawing: Drawing, flame: readonly Dot[], tongues: readonly number[]): Drawing {
  const columns = Map.groupBy(flame, ({ x }) => x)
  const dots = [...columns].flatMap(([x, column]) => {
    const ys = column.map(({ y }) => y)
    const ground = Math.max(...ys)
    let top = ground
    while (ys.includes(top - 1)) top--
    const by = tongues[x % tongues.length]
    const above = letterAt(drawing, x, top - 1)
    const isOpen = top > 0 && (above === CLEAR || !isOutline(drawing.colours[above]) || ground - top > 2)
    if (by === 0 || ground - top < 2 || (by === 1 && !isOpen)) return []
    const at = (y: number) => letterAt(drawing, x, y)
    if (by === 1) return span(top - 1, ground - 1).map((y) => ({ x, y, letter: at(y + 1) }))
    return [{ x, y: top, letter: above }, ...span(top + 1, ground).map((y) => ({ x, y, letter: at(y - 1) }))]
  })
  return withPixels(drawing, dots)
}

const span = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i)

/** The light that shines through, so much stronger. */
function glowing(drawing: Drawing, by: number): Drawing {
  if (by === 1) return drawing
  const colours = Object.entries(drawing.colours).map(([letter, colour]) => {
    const [red, green, blue, alpha] = rgbaOf(colour)
    return [letter, alpha < 255 ? colourOfRgba([red, green, blue, Math.min(250, Math.round(alpha * by))]) : colour]
  })
  return { ...drawing, colours: Object.fromEntries(colours) }
}
