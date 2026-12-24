// How is this picture cut into tiles? Two signs are read: empty gutters
// between the tiles, and colour jumps that sit on the lines of a grid. Where
// both are silent, gaps that fit to the last px are still worth asking about.
//
// The rule is NOT "best score wins". Tiles that belong together in blocks
// make twice the true size score higher, tiles with an inner pattern half
// of it. So the project's own size is asked first and only has to be good
// enough. GTK-free so it can be unit-tested.

import { readGaps, widestBorder, widestGap } from './sheet-gaps.ts'
import { type AxisProfile, readSheetProfile, type SheetPicture, type SheetProfile } from './sheet-profile.ts'
import { gridDimensions, isUsableGrid, type SheetSlicing } from './sprite-set-import.model.ts'

export interface SheetGuess {
  readonly slicing: Required<SheetSlicing>
  readonly columns: number
  readonly rows: number
  /**
   * The picture itself shows this grid. Only the first guess can be sure.
   * `false` means "ask the person".
   */
  readonly sure: boolean
}

/** The usual tile sizes, most common first. */
const COMMON_SIZES = [16, 32, 48, 64, 24, 8] as const
const DEFAULT_SIZE = COMMON_SIZES[0]

/** How much stronger than the average the jump on the grid lines must be. */
const SEAM_FLOOR = 1.5
/** ... and than on the same lines moved sideways, which a real grid does not survive. */
const PHASE_FLOOR = 1.4
/** Below this mean jump (of 1020) the "seam" is one step of a soft gradient. */
const FAINT_JUMP = 4
/** Lines at or below this carry no seam of their own. */
const SILENT = 1.25
/** Inner lines this strong, against the grid lines, may be the real grid. */
const RIVAL = 0.75
/** With fewer lines than this a match can be luck. */
const MIN_SEAMS = 6
const MIN_GUTTERS = 4
/** Fewer equal neighbours than this is a photo; stored block-wise it shows a false 8 px grid. */
const PIXEL_ART_EVENNESS = 0.2

type Axes = readonly [AxisProfile, AxisProfile]

function toGuess(axes: Axes, size: number, spacing: number, margin: number, sure: boolean): SheetGuess {
  const slicing = { spriteWidth: size, spriteHeight: size, spacing, margin }
  return { slicing, ...gridDimensions(axes[0].length, axes[1].length, slicing), sure }
}

// --- Gutters ---------------------------------------------------------------

/** How many gutters the axis shows, all of them filled with `colour`; `null` when one is not empty. */
function countGutters(axis: AxisProfile, size: number, spacing: number, margin: number, colour: number): number | null {
  const isEmpty = (from: number, to: number) => {
    for (let i = from; i < to; i++) if (axis.fill[i] !== colour) return false
    return true
  }
  // A strip has no gutter this way, but then the one cell must fill it.
  if (axis.length === size + 2 * margin) return isEmpty(0, margin) ? 0 : null
  if (!isEmpty(0, margin)) return null
  const period = size + spacing
  let gutters = 0
  let touched = 0
  for (let at = margin + size; at + spacing < axis.scanned - margin; at += period) {
    if (!isEmpty(at, at + spacing)) return null
    gutters++
    if (axis.fill[at - 1] !== colour || axis.fill[at + spacing] !== colour) touched++
  }
  // Drawings that never reach the gutter are padded, and padding proves no gutter.
  return gutters > 0 && touched * 2 >= gutters ? gutters : null
}

function gutterGuess(axes: Axes, sizes: readonly number[]): SheetGuess | null {
  const [across, down] = axes
  for (const size of sizes) {
    for (let spacing = 1; spacing * 4 <= size; spacing++) {
      for (let margin = 0; margin * 2 <= size; margin++) {
        const colour = (across.length > size + 2 * margin ? across : down).fill[margin + size]
        if (colour === null || colour === undefined) continue
        const columns = countGutters(across, size, spacing, margin, colour)
        if (columns === null) continue
        const rows = countGutters(down, size, spacing, margin, colour)
        if (rows !== null && columns + rows >= MIN_GUTTERS) return toGuess(axes, size, spacing, margin, true)
      }
    }
  }
  return null
}

// --- Seams -----------------------------------------------------------------

interface Seams {
  readonly lines: number
  readonly passes: boolean
  /** Jump on the lines `offset` px after each grid line, 1 = as anywhere else. */
  at(offset: number): number
}

/** Fold the jumps of one axis at `size`, so that every grid line lands on 0. */
function readSeams(axis: AxisProfile, size: number, margin: number): Seams {
  // One cell only: nothing to see on this axis, and nothing against it.
  if (axis.length === size + 2 * margin) return { lines: 0, passes: true, at: () => 1 }
  const sums = new Float64Array(size)
  const counts = new Uint32Array(size)
  const end = Math.min(axis.scanned, axis.length - margin)
  let total = 0
  for (let i = margin + 1; i < end; i++) {
    sums[(i - margin) % size] += axis.jump[i]
    counts[(i - margin) % size]++
    total += axis.jump[i]
  }
  const average = total / Math.max(1, end - margin - 1)
  const at = (offset: number) => (average > 0 && counts[offset] > 0 ? sums[offset] / counts[offset] / average : 0)

  let strong = 0
  for (let i = margin + size; i < end; i += size) if (axis.jump[i] >= average) strong++
  let besideGrid = 0
  // Halves and quarters of a tile are often drawn too; they do not speak against the grid.
  for (let offset = 1; offset < size; offset++) {
    if ((offset * 4) % size !== 0 && (offset * 3) % size !== 0) besideGrid = Math.max(besideGrid, at(offset))
  }
  const lines = counts[0]
  const passes =
    lines > 0 &&
    at(0) >= SEAM_FLOOR &&
    at(0) >= PHASE_FLOOR * besideGrid &&
    at(0) * average >= FAINT_JUMP &&
    // One hard edge that happens to lie on the grid is not a grid.
    strong * 2 >= lines
  return { lines, passes, at }
}

interface Candidate {
  readonly size: number
  readonly margin: number
  readonly seams: readonly [Seams, Seams]
}

function seamCandidate(axes: Axes, size: number, margin: number): Candidate | null {
  const seams = [readSeams(axes[0], size, margin), readSeams(axes[1], size, margin)] as const
  if (!seams.every((seam) => seam.passes)) return null
  return seams[0].lines + seams[1].lines >= MIN_SEAMS ? { size, margin, seams } : null
}

function fits(axes: Axes, size: number, margin: number): boolean {
  return axes.every((axis) => axis.length - 2 * margin >= size && (axis.length - 2 * margin) % size === 0)
}

/** Offsets of the lines that cut a cell of `size` into `parts`. */
function innerLines(size: number, parts: number): number[] {
  return size % parts === 0 ? Array.from({ length: parts - 1 }, (_, i) => ((i + 1) * size) / parts) : []
}

/** Move up to 2 or 3 times the size while the lines in between show nothing. */
function growToRealSize(axes: Axes, start: Candidate): { candidate: Candidate; doubtful: boolean } {
  for (const factor of [2, 3]) {
    const size = start.size * factor
    const inner = innerLines(size, factor)
    const seams = [readSeams(axes[0], size, start.margin), readSeams(axes[1], size, start.margin)] as const
    const silent = seams.every((seam) => seam.passes && inner.every((offset) => seam.at(offset) <= SILENT))
    if (!silent) continue
    if (!fits(axes, size, start.margin)) return { candidate: start, doubtful: true }
    return growToRealSize(axes, { size, margin: start.margin, seams })
  }
  return { candidate: start, doubtful: false }
}

/** Halves and thirds of the size that would explain the picture just as well. */
function smallerRivals({ size, seams }: Candidate): number[] {
  return [2, 3]
    .filter((parts) => {
      const inner = innerLines(size, parts)
      const isStrong = (seam: Seams) => inner.every((offset) => seam.at(offset) >= RIVAL * seam.at(0))
      return inner.length > 0 && seams.every((seam) => seam.lines === 0 || isStrong(seam))
    })
    .map((parts) => size / parts)
}

/** Width of the one-coloured frame around the whole picture. */
function frameWidth(axes: Axes): number {
  const colour = axes[0].fill[0]
  if (colour === null || colour === undefined) return 0
  // A side that was not read cannot be checked.
  if (axes.some((axis) => axis.scanned < axis.length)) return 0
  const depth = (fill: ReadonlyArray<number | null>) => {
    const inside = fill.findIndex((line) => line !== colour)
    return inside < 0 ? 0 : inside
  }
  return Math.min(...axes.flatMap(({ fill }) => [depth(fill), depth([...fill].reverse())]))
}

function seamGuesses(profile: SheetProfile, axes: Axes, sizes: readonly number[]): SheetGuess[] {
  if (profile.evenness < PIXEL_ART_EVENNESS) return []
  const frame = frameWidth(axes)
  const margins = frame > 0 ? [0, frame] : [0]
  const fitting: SheetGuess[] = []
  const loose: SheetGuess[] = []
  for (const margin of margins) {
    for (const size of sizes) {
      // A frame wider than a tile is more likely empty tiles.
      if (margin > size) continue
      const found = seamCandidate(axes, size, margin)
      if (!found) continue
      if (!fits(axes, size, margin)) {
        // A frame that leaves no whole tiles is no frame, only air inside the first tile.
        if (margin === 0) loose.push(toGuess(axes, size, 0, margin, false))
        continue
      }
      const { candidate, doubtful } = growToRealSize(axes, found)
      const rivals = smallerRivals(candidate)
      // Enlarged pixel art has "seams" every 2 or 4 px. That is no sign of tiles.
      if (rivals.some((rival) => !COMMON_SIZES.some((common) => common === rival))) continue
      fitting.push(toGuess(axes, candidate.size, 0, margin, !doubtful && rivals.length === 0))
    }
  }
  return [...fitting, ...loose]
}

// --- Gaps that prove nothing by themselves ----------------------------------

/**
 * Things with air around them, or only a handful of tiles: the gaps are
 * there, but could also be air inside bigger tiles. Never sure.
 */
function gapGuesses(profile: SheetProfile, axes: Axes, sizes: readonly number[]): SheetGuess[] {
  const found: Array<{ guess: SheetGuess; edged: boolean; drift: number; oddBorder: boolean }> = []
  for (const size of sizes) {
    for (let spacing = 0; spacing <= widestGap(size); spacing++) {
      for (let margin = spacing === 0 ? 1 : 0; margin <= widestBorder(size); margin++) {
        const guess = toGuess(axes, size, spacing, margin, false)
        const gaps = readGaps(profile, guess.slicing)
        // Some empty rows are normal in a sheet of tiles, but not most of them.
        if (!gaps || gaps.bare * 2 > guess.columns + guess.rows || guess.columns * guess.rows < 2) continue
        found.push({ guess, ...gaps, oddBorder: margin !== 0 && margin !== spacing })
      }
    }
  }
  return found
    .sort(
      (a, b) =>
        Number(b.edged) - Number(a.edged) ||
        Math.round(a.drift) - Math.round(b.drift) ||
        Number(a.oddBorder) - Number(b.oddBorder),
    )
    .slice(0, 1)
    .map(({ guess }) => guess)
}

// --- All together ----------------------------------------------------------

/** What is left when the picture says nothing: sizes that divide it, the project's own first. */
function blindGuesses(axes: Axes, sizes: readonly number[]): SheetGuess[] {
  const guesses = sizes.map((size) => toGuess(axes, size, 0, 0, false))
  const [own, ...others] = guesses
  const dividing = others.filter(({ slicing }) => fits(axes, slicing.spriteWidth, 0))
  if (isUsableGrid(own)) return [own, ...dividing]
  const [width, height] = [axes[0].length, axes[1].length]
  // Smaller than one tile of the project: take the picture as it is.
  if (width > 0 && height > 0) {
    const slicing = { spriteWidth: width, spriteHeight: height, spacing: 0, margin: 0 }
    return [{ slicing, columns: 1, rows: 1, sure: false }, ...dividing]
  }
  return [own]
}

function withoutRepeats(guesses: readonly SheetGuess[]): SheetGuess[] {
  const seen = new Set<string>()
  return guesses.filter(({ slicing }) => {
    const key = `${slicing.spriteWidth} ${slicing.spriteHeight} ${slicing.spacing} ${slicing.margin}`
    return !seen.has(key) && seen.add(key)
  })
}

/**
 * Guess how `picture` is cut into square tiles, best guess first. Never
 * empty, never throws on an empty picture. Gutters must be equally wide
 * both ways, because a sheet has only one `spacing`.
 */
export function guessTiles(picture: SheetPicture, projectTileSize: number): SheetGuess[] {
  const own = Number.isInteger(projectTileSize) && projectTileSize >= 2 ? projectTileSize : DEFAULT_SIZE
  const sizes = [...new Set([own, ...COMMON_SIZES])]
  const profile = readSheetProfile(picture)
  const axes: Axes = [profile.across, profile.down]
  const gutter = gutterGuess(axes, sizes)
  const seams = seamGuesses(profile, axes, sizes)
  const blind = blindGuesses(axes, sizes)
  const gaps = gutter ? [] : gapGuesses(profile, axes, sizes)
  // Tiles without gaps would leave px over, and those with gaps do not.
  const gapsFirst = !seams.some(({ slicing }) => fits(axes, slicing.spriteWidth, slicing.margin)) && !fits(axes, own, 0)
  const guesses = [
    ...(gutter ? [gutter] : []),
    ...(gapsFirst ? gaps : []),
    ...seams,
    ...blind.slice(0, 1),
    ...gaps,
    ...blind.slice(1),
  ]
  return withoutRepeats(guesses).map((guess, index) => (index === 0 ? guess : { ...guess, sure: false }))
}
