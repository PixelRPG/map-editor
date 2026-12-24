// Do gaps and a border of one colour run exactly between the cells of a
// given cut? Asked by both guesses, for figures and for tiles. GTK-free.

import type { AxisProfile, SheetProfile } from './sheet-profile.ts'
import type { SheetSlicing } from './sprite-set-import.model.ts'

export interface GapReading {
  /**
   * Most drawings reach the gaps (or the border), so the gaps show by
   * themselves. Without that they may just as well be air inside the cells.
   */
  readonly edged: boolean
  /** How many px the drawings wander off their place from the first cell to the last. 0 in the true cut. */
  readonly drift: number
  /** Columns and rows of cells that hold no drawing at all. */
  readonly bare: number
}

/** Gaps wider than a quarter of the cell are more likely empty cells. */
export function widestGap(size: number): number {
  return Math.floor(size / 4)
}

/** ... and so is a border wider than half of it. */
export function widestBorder(size: number): number {
  return Math.floor(size / 2)
}

/** How many cells fill `length` px to the last one, or 0 when px are left over. */
export function exactCells(length: number, size: number, spacing: number, margin: number): number {
  const cells = (length - 2 * margin + spacing) / (size + spacing)
  return Number.isInteger(cells) && cells > 0 ? cells : 0
}

interface AxisCut {
  readonly axis: AxisProfile
  readonly size: number
  readonly cells: number
}

/** Steepness of the line through `points`, by least squares. */
function slope(points: ReadonlyArray<readonly [number, number]>): number {
  const mean = (of: 0 | 1) => points.reduce((sum, point) => sum + point[of], 0) / points.length
  const [meanX, meanY] = [mean(0), mean(1)]
  const spread = points.reduce((sum, [x]) => sum + (x - meanX) ** 2, 0)
  return spread > 0 ? points.reduce((sum, [x, y]) => sum + (x - meanX) * (y - meanY), 0) / spread : 0
}

/** Where the drawings sit in the cells of one axis: how far they wander, and how many cells are empty. */
function readCells({ axis, size, cells }: AxisCut, spacing: number, margin: number): { drift: number; bare: number } {
  const middles: Array<readonly [number, number]> = []
  let bare = 0
  for (let cell = 0; cell < cells; cell++) {
    const start = margin + cell * (size + spacing)
    if (start + size > axis.scanned) break
    let [first, last] = [-1, -1]
    for (let i = 0; i < size; i++) {
      // A line of one colour is the ground of the cell, whatever colour that is.
      if (axis.fill[start + i] !== null) continue
      if (first < 0) first = i
      last = i
    }
    if (first < 0) bare++
    else middles.push([cell, (first + last) / 2])
  }
  return { drift: Math.abs(slope(middles)) * (cells - 1), bare }
}

function readAxis({ axis, size, cells }: AxisCut, spacing: number, margin: number, colour: number) {
  const { fill, scanned } = axis
  const isGap = (from: number, to: number) => {
    for (let i = from; i < Math.min(to, scanned); i++) if (fill[i] !== colour) return false
    return true
  }
  if (!isGap(0, margin) || !isGap(axis.length - margin, axis.length)) return null

  /** Lines right beside a gap, and how many of them hold something else than its colour. */
  let [beside, touched] = [0, 0]
  const lookBeside = (line: number) => {
    if (line >= scanned) return
    beside++
    if (fill[line] !== colour) touched++
  }
  for (let cell = 0; cell < cells; cell++) {
    const start = margin + cell * (size + spacing)
    if (start + size > scanned) break
    if (cell > 0 && !isGap(start - spacing, start)) return null
    if (spacing > 0 ? cell > 0 : margin > 0 && cell === 0) lookBeside(start)
    if (spacing > 0 ? cell < cells - 1 : margin > 0 && cell === cells - 1) lookBeside(start + size - 1)
  }
  return { beside, touched, ...readCells({ axis, size, cells }, spacing, margin) }
}

/**
 * Read the gaps and the border of `slicing`; `null` when the picture is not
 * cut exactly like that, or when something is drawn where they should be.
 */
export function readGaps({ across, down }: SheetProfile, slicing: Required<SheetSlicing>): GapReading | null {
  const { spriteWidth, spriteHeight, spacing, margin } = slicing
  const cuts = [
    { axis: across, size: spriteWidth, cells: exactCells(across.length, spriteWidth, spacing, margin) },
    { axis: down, size: spriteHeight, cells: exactCells(down.length, spriteHeight, spacing, margin) },
  ]
  if (cuts.some(({ cells }) => cells === 0)) return null

  const gapped = cuts.find(({ cells }) => cells > 1)
  const colour = margin > 0 ? across.fill[0] : gapped && spacing > 0 ? gapped.axis.fill[gapped.size] : null
  if (colour === null || colour === undefined) return null

  const read = cuts.map((cut) => readAxis(cut, spacing, margin, colour))
  const [x, y] = read
  if (!x || !y) return null
  const beside = x.beside + y.beside
  return {
    edged: beside > 0 && (x.touched + y.touched) * 2 >= beside,
    drift: x.drift + y.drift,
    bare: x.bare + y.bare,
  }
}

/** The drift of a cut without gaps, see {@link GapReading.drift}. */
export function readDrift({ across, down }: SheetProfile, { spriteWidth, spriteHeight }: SheetSlicing): number {
  const of = (axis: AxisProfile, size: number) =>
    readCells({ axis, size, cells: Math.floor(axis.length / size) }, 0, 0).drift
  return of(across, spriteWidth) + of(down, spriteHeight)
}
