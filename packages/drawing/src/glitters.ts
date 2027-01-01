import { lightnessOf } from './colour.ts'
import { isOutline, isSeeThrough } from './colour-kinds.ts'
import { CLEAR, type Drawing, sizeOf } from './drawing.ts'
import { Legend } from './edits.ts'
import { type Movement, stepsOf } from './movement.ts'
import { type Dot, dotsOf, letterAt, withPixels } from './pixel-map.ts'

/** So far apart are two places that glitter one after the other. */
const APART = 7

const SIDES = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const

/** Light on metal: still for long, then a little star where it is lightest. `null` for a picture with nothing on it. */
export function glitters(drawing: Drawing): Movement | null {
  const places = lightest(drawing)
  if (places.length === 0) return null
  const legend = new Legend(drawing.colours)
  const [white, light] = [legend.letterOf('#ffffff'), legend.letterOf('#ffffff90')]
  const lit = { ...drawing, colours: legend.colours }
  const pictures = places.flatMap(({ x, y }) => {
    const spark = { x, y, letter: white }
    // A star on top of an edge would be a hole in it.
    const arms = SIDES.map(([dx, dy]) => ({ x: x + dx, y: y + dy, letter: white })).filter(
      (arm) => !isEdge(drawing, arm),
    )
    const ends = SIDES.map(([dx, dy]) => ({ x: x + 2 * dx, y: y + 2 * dy, letter: light }))
    return [
      withPixels(lit, [spark]),
      withPixels(lit, [...ends.filter((end) => letterAt(drawing, end.x, end.y) === CLEAR), ...arms, spark]),
    ]
  })
  const star = (at: number) => [[at, 1] as const, [at + 1, 1] as const, [at, 1] as const]
  return { pictures, steps: stepsOf([0, 16], ...star(1), ...(places.length > 1 ? [[0, 7] as const, ...star(3)] : [])) }
}

function isEdge(drawing: Drawing, { x, y }: Pick<Dot, 'x' | 'y'>): boolean {
  const letter = letterAt(drawing, x, y)
  return letter !== CLEAR && isOutline(drawing.colours[letter])
}

/** Where light falls: the lightest places with the least edge around them. */
function lightest(drawing: Drawing): Dot[] {
  const { width, height } = sizeOf(drawing)
  const lightness = ({ x, y, letter }: Dot) =>
    lightnessOf(drawing.colours[letter]) -
    30 * SIDES.filter(([dx, dy]) => isEdge(drawing, { x: x + dx, y: y + dy })).length
  const inside = dotsOf(drawing)
    .filter(
      ({ x, y, letter }) => x > 0 && y > 0 && x < width - 1 && y < height - 1 && !isSeeThrough(drawing.colours[letter]),
    )
    .map((dot) => ({ dot, light: lightness(dot) }))
    .sort((a, b) => b.light - a.light || a.dot.y - b.dot.y || a.dot.x - b.dot.x)
  const [first] = inside
  if (!first) return []
  const other = inside.find(({ dot: { x, y } }) => Math.abs(x - first.dot.x) + Math.abs(y - first.dot.y) >= APART)
  return other && other.light > first.light - 25 ? [first.dot, other.dot] : [first.dot]
}
