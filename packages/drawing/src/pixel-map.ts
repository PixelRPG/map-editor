import type { Colour } from './colour.ts'
import { CLEAR, type Drawing } from './drawing.ts'

/** One pixel of a picture that is drawn. */
export interface Dot {
  readonly x: number
  readonly y: number
  readonly letter: string
}

export const letterAt = ({ rows }: Pick<Drawing, 'rows'>, x: number, y: number): string => rows[y]?.[x] ?? CLEAR

export function dotsOf({ rows }: Pick<Drawing, 'rows'>): Dot[] {
  return rows.flatMap((row, y) => [...row].flatMap((letter, x) => (letter === CLEAR ? [] : [{ x, y, letter }])))
}

/** The letters whose colour is of some kind. There are a few of them, and hundreds of pixels to ask about. */
export function lettersThat({ colours }: Pick<Drawing, 'colours'>, is: (colour: Colour) => boolean): Set<string> {
  return new Set(Object.keys(colours).filter((letter) => is(colours[letter])))
}

/** `drawing` with other letters at some places; the last one of a place counts. */
export function withPixels(drawing: Drawing, dots: Iterable<Dot>): Drawing {
  const rows = drawing.rows.map((row) => [...row])
  for (const { x, y, letter } of dots) if (rows[y]?.[x] !== undefined) rows[y][x] = letter
  return { ...drawing, rows: rows.map((row) => row.join('')) }
}

/** What hangs together in `dots`, corner to corner too, in the order of its first pixel. */
export function patchesOf(dots: readonly Dot[]): Dot[][] {
  const left = new Map(dots.map((dot) => [`${dot.x},${dot.y}`, dot]))
  const patches: Dot[][] = []
  for (const first of dots) {
    if (!left.delete(`${first.x},${first.y}`)) continue
    const patch = [first]
    for (const { x, y } of patch) {
      for (const [dx, dy] of AROUND) {
        const key = `${x + dx},${y + dy}`
        const next = left.get(key)
        if (next && left.delete(key)) patch.push(next)
      }
    }
    patches.push(patch)
  }
  return patches
}

const AROUND = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => [dx, dy])).filter(([dx, dy]) => dx !== 0 || dy !== 0)

/** The letter there is most of, `null` of none. */
export function commonest(letters: Iterable<string>): string | null {
  const counts = new Map<string, number>()
  for (const letter of letters) counts.set(letter, (counts.get(letter) ?? 0) + 1)
  return [...counts].reduce<[string | null, number]>((best, one) => (one[1] > best[1] ? one : best), [null, 0])[0]
}
