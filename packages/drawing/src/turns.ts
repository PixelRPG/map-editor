import { CLEAR, type Drawing, sizeOf } from './drawing.ts'
import { DrawingError, DrawingProblem } from './drawing.error.ts'

/** `sideways`: left becomes right. `upside-down`: top becomes bottom. */
export type MirrorWay = 'sideways' | 'upside-down'

const reversed = (row: string) => [...row].reverse().join('')

export function mirrored(drawing: Drawing, way: MirrorWay = 'sideways'): Drawing {
  const rows = way === 'sideways' ? drawing.rows.map(reversed) : [...drawing.rows].reverse()
  return { ...drawing, rows }
}

/** A picture of which only the left half was drawn: the right one is the same, mirrored. */
export function withMirroredHalf(half: Drawing): Drawing {
  return { ...half, rows: half.rows.map((row) => row + reversed(row)) }
}

/** Turned by so many quarters, clockwise. */
export function turned(drawing: Drawing, quarters = 1): Drawing {
  const times = ((quarters % 4) + 4) % 4
  let { rows } = drawing
  for (let i = 0; i < times; i++) {
    const before = rows
    rows = [...before[0]].map((_, x) =>
      before
        .map((row) => row[x])
        .reverse()
        .join(''),
    )
  }
  return { ...drawing, rows }
}

export interface Shift {
  /** Pixels to the right; to the left below 0. */
  readonly right?: number
  /** Pixels down; up below 0. */
  readonly down?: number
  /** What goes out on one side comes in on the other, as for a tile. */
  readonly wraps?: boolean
}

/** Moved on its ground. Throws when something drawn would go out of the picture. */
export function shifted(drawing: Drawing, { right = 0, down = 0, wraps = false }: Shift): Drawing {
  const { width, height } = sizeOf(drawing)
  const inside = (value: number, length: number) => (wraps ? ((value % length) + length) % length : value)
  const rows = drawing.rows.map((_, y) =>
    Array.from({ length: width }, (_, x) => {
      return drawing.rows[inside(y - down, height)]?.[inside(x - right, width)] ?? CLEAR
    }).join(''),
  )
  const [before, after] = [drawing.rows, rows].map(drawnPixels)
  if (after < before) {
    const lost = `${before - after} pixels would go out of the picture`
    throw new DrawingError(DrawingProblem.Outside, `${lost}. Move it less far, wipe them first, or let it wrap.`)
  }
  return { ...drawing, rows }
}

const drawnPixels = (rows: readonly string[]) => rows.join('').replaceAll(CLEAR, '').length
