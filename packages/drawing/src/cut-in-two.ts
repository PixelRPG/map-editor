import type { Picture } from './picture.ts'

/** What joins two parts may bend: a stem, the rod of a pendulum. */
const THIN = 3
const SLIDES = [1, -1, 2, -2] as const

/** The pixel as one number, 0 for a clear one and beyond the picture. */
export function pixelAt({ data, width, height, stride = width * 4 }: Picture, x: number, y: number): number {
  const at = y * stride + x * 4
  if (x < 0 || y < 0 || x >= width || y >= height || data[at + 3] === 0) return 0
  return ((data[at] << 24) | (data[at + 1] << 16) | (data[at + 2] << 8) | data[at + 3]) >>> 0
}

/** A picture line by line: its rows from the top, or its columns from the left. */
interface Lines {
  readonly count: number
  readonly length: number
  at(line: number, along: number): number
}

const rowsOf = (picture: Picture): Lines => ({
  count: picture.height,
  length: picture.width,
  at: (line, along) => pixelAt(picture, along, line),
})
const columnsOf = (picture: Picture): Lines => ({
  count: picture.width,
  length: picture.height,
  at: (line, along) => pixelAt(picture, line, along),
})

/**
 * Where `next` is `one` with a part slid along a straight line, and the rest as it was: `along row 8: all above it went
 * 1 right`. `null` where it is not, where only something thin joins the two, and for ground, whose halves may flow by
 * themselves. A part that goes towards the other or away from it is no fault: so breathes a chest.
 */
export function cutInTwo(one: Picture, next: Picture): string | null {
  const across = slidIn(rowsOf(one), rowsOf(next))
  if (across) {
    const { line, isBefore, by } = across
    return `along row ${line}: all ${isBefore ? 'above' : 'from'} it went ${Math.abs(by)} ${by > 0 ? 'right' : 'left'}`
  }
  const down = slidIn(columnsOf(one), columnsOf(next))
  if (!down) return null
  const { line, isBefore, by } = down
  return `along column ${line}: all ${isBefore ? 'left of' : 'from'} it went ${Math.abs(by)} ${by > 0 ? 'down' : 'up'}`
}

/** The line where the other part begins, and which of the two slid how far. */
interface Slid {
  readonly line: number
  readonly isBefore: boolean
  readonly by: number
}

function slidIn(one: Lines, next: Lines): Slid | null {
  const lines = Array.from({ length: one.count }, (_, line) => line)
  const alongs = Array.from({ length: one.length }, (_, along) => along)
  const isMoved = (line: number, by: number) =>
    alongs.every((along) => next.at(line, along) === one.at(line, along - by))
  const stays = lines.map((line) => isMoved(line, 0))
  if (stays.every(Boolean)) return null
  for (const by of SLIDES) {
    const slid = lines.map((line) => isMoved(line, by))
    for (const isBefore of [true, false]) {
      const [before, behind] = isBefore ? [slid, stays] : [stays, slid]
      const cuts = lines.filter((cut) => cut > 0 && lines.every((line) => (line < cut ? before : behind)[line]))
      // Where a line may belong to both parts, it is cut where least is joined.
      const line = cuts.reduce<number | null>(
        (best, cut) => (best === null || joined(one, cut) < joined(one, best) ? cut : best),
        null,
      )
      if (line !== null && joined(one, line) > THIN && joined(one, line) < one.length) return { line, isBefore, by }
    }
  }
  return null
}

/** So many pixels beside each other hold the line to the one before it. */
function joined(lines: Lines, line: number): number {
  let [longest, run] = [0, 0]
  for (let along = 0; along < lines.length; along++) {
    run = lines.at(line - 1, along) && lines.at(line, along) ? run + 1 : 0
    longest = Math.max(longest, run)
  }
  return longest
}
