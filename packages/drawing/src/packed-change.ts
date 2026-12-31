import { type Colour, colourOf } from './colour.ts'
import type { ChangedPixel, PixelChange } from './change.ts'

/** One colour, `null` for clear, and where it is: `row, first column, last column`, again and again. */
export type PackedColour = readonly [colour: Colour | null, ...runs: number[]]

/** A {@link PixelChange} as it travels to a friend: a filled picture is one short line for each row. */
export type PackedChange = readonly PackedColour[]

/** The pixels a change can be about. The columns of a picture need not count from 0, see `PixelHistory`. */
export interface PixelBox {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

export function packedChange({ cells }: PixelChange): PackedChange {
  const sorted = [...cells].sort(([x1, y1], [x2, y2]) => y1 - y2 || x1 - x2)
  const colours = new Map<Colour | null, number[]>()
  for (const [x, y, colour] of sorted) {
    const runs = colours.get(colour) ?? []
    colours.set(colour, runs)
    if (runs.at(-3) === y && runs.at(-1) === x - 1) runs[runs.length - 1] = x
    else runs.push(y, x, x)
  }
  return [...colours].map(([colour, runs]) => [colour, ...runs])
}

/**
 * The way back. `packed` comes from somebody else: `null` when it is no change of
 * a picture, or says more than the box holds, which a few numbers could do.
 * Pixels outside the box are left out.
 */
export function unpackedChange(packed: unknown, { left, top, width, height }: PixelBox): PixelChange | null {
  if (!Array.isArray(packed)) return null
  const cells: ChangedPixel[] = []
  for (const entry of packed) {
    if (!Array.isArray(entry) || entry.length % 3 !== 1) return null
    const [written, ...runs] = entry as [unknown, ...unknown[]]
    if (!runs.every(Number.isSafeInteger)) return null
    const colour = readColour(written)
    if (colour === undefined) return null
    for (let at = 0; at < runs.length; at += 3) {
      const [y, first, last] = runs.slice(at, at + 3) as number[]
      if (first > last) return null
      if (y < top || y >= top + height) continue
      const [from, to] = [Math.max(first, left), Math.min(last, left + width - 1)]
      if (cells.length + to - from + 1 > width * height) return null
      for (let x = from; x <= to; x++) cells.push([x, y, colour])
    }
  }
  return { cells }
}

function readColour(written: unknown): Colour | null | undefined {
  if (written === null) return null
  if (typeof written !== 'string') return undefined
  try {
    return colourOf(written)
  } catch {
    return undefined
  }
}
