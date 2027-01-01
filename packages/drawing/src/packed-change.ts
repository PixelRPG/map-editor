import { type Colour, colourOf } from './colour.ts'
import type { ChangedPixel, PixelChange } from './change.ts'
import type { Size } from './drawing.ts'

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

/**
 * The column that is 0 for whoever keeps or sends strokes. Another picture on its sheet can make a picture wider, by as
 * much on both sides, so this one stays where it is.
 */
export const middleColumn = ({ width }: Size): number => Math.floor(width / 2)

/** A picture of this size, its columns counted from {@link middleColumn}. */
export const boxAround = ({ width, height }: Size): PixelBox => ({
  left: -middleColumn({ width, height }),
  top: 0,
  width,
  height,
})

/** The change so many columns further right, or left for less than 0. */
export const movedAcross = ({ cells }: PixelChange, by: number): PixelChange => ({
  cells: cells.map(([x, y, colour]): ChangedPixel => [x + by, y, colour]),
})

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
 * Pixels outside the box are left out. `word`: what else than a colour a pixel
 * may be, see `AS_PICTURE`.
 */
export function unpackedChange(
  packed: unknown,
  { left, top, width, height }: PixelBox,
  word?: string,
): PixelChange | null {
  if (!Array.isArray(packed)) return null
  const cells: ChangedPixel[] = []
  for (const entry of packed) {
    if (!Array.isArray(entry) || entry.length % 3 !== 1) return null
    const [written, ...runs] = entry as [unknown, ...unknown[]]
    if (!runs.every(Number.isSafeInteger)) return null
    const colour = word !== undefined && written === word ? word : readColour(written)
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
