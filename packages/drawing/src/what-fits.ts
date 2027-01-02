import { type Jump, jumpsAtEdges, newNeighbours } from './comes-again.ts'
import type { Size } from './drawing.ts'
import { colourAt, type Picture } from './picture.ts'

/** What of a house or a fence may come again as it gets larger, guessed from its picture alone. */

/** A tile of a picture, counted from the top left. */
export interface TileOfPicture {
  readonly x: number
  readonly y: number
}

type Along = 'columns' | 'rows'

/** More columns side by side are rather a piece of the house than something that repeats. */
const MOST_TOGETHER = 3
/** So much of an edge may jump: a nail on a plank is not seen, a plank that ends is. */
const MAY_JUMP = 0.04
/** So many changes of colour in each line of its tile make a door; a plain wall has fewer. */
const BUSY_AS_A_DOOR = 0.75

/** Where its door probably is: the tile with most in it in the lowest row, and not at a corner. `null` = there is none. */
export function likelyDoor(picture: Picture, tile: Size): TileOfPicture | null {
  const { columns, rows } = tilesIn(picture, tile)
  // A fence has none.
  if (rows < 2) return null
  const inner = range(columns).filter((x) => columns < 3 || (x > 0 && x < columns - 1))
  const lowest = { y: (rows - 1) * tile.height, height: tile.height }
  const busy = inner.map((x) => ({
    x,
    changes: changesIn(picture, { x: x * tile.width, width: tile.width, ...lowest }),
  }))
  const [door] = busy.toSorted((a, b) => b.changes - a.changes)
  return door.changes >= tile.height * BUSY_AS_A_DOOR ? { x: door.x, y: rows - 1 } : null
}

/**
 * The columns that may come in together as it gets wider, none where no edge fits. Of several the
 * calmest, so a plain wall before a window, and then the same on both sides. `never` has the door.
 */
export function likelyWider(picture: Picture, tile: Size, never: readonly number[] = []): number[] {
  const { columns } = tilesIn(picture, tile)
  const blocks = range(columns).flatMap((from) =>
    range(Math.min(MOST_TOGETHER, columns - from)).map((more) => range(more + 1).map((i) => from + i)),
  )
  const pairs = range(Math.floor(columns / 2)).flatMap((x) => (columns - 1 - x > x + 1 ? [[x, columns - 1 - x]] : []))
  return calmest(picture, tile, 'columns', [...blocks, ...pairs], never)
}

/** The row that may come in as it gets taller, in a list like {@link likelyWider}. */
export function likelyTaller(picture: Picture, tile: Size, never: readonly number[] = []): number[] {
  const { rows } = tilesIn(picture, tile)
  return calmest(
    picture,
    tile,
    'rows',
    range(rows).map((row) => [row]),
    never,
  )
}

function calmest(
  picture: Picture,
  tile: Size,
  along: Along,
  choices: readonly (readonly number[])[],
  never: readonly number[],
): number[] {
  const isAcross = along === 'columns'
  const long = isAcross ? tile.width : tile.height
  const [all, lines] = isAcross ? [picture.width / long, picture.height] : [picture.height / long, picture.width]
  const areas = range(all).map((at) =>
    isAcross ? { x: at * long, y: 0, width: long, height: lines } : { x: 0, y: at * long, width: lines, height: long },
  )
  const empty = areas.flatMap((area, at) => (isEmpty(picture, area) ? [at] : []))
  const not = new Set([...never, ...empty])
  const fits = (choice: readonly number[]) => hasNoSeam(picture, twice(all, choice), along, { long, lines })
  const changes = areas.map((area) => changesIn(picture, area, along))
  return (
    choices
      .filter((choice) => choice.length < all && !choice.some((at) => not.has(at)) && fits(choice))
      .map((choice) => ({
        choice: [...choice],
        busy: choice.reduce((sum, at) => sum + changes[at], 0) / choice.length,
        aside: Math.abs(choice[0] + choice[choice.length - 1] - (all - 1)),
      }))
      .toSorted((a, b) => a.busy - b.busy || a.aside - b.aside || a.choice.length - b.choice.length)
      .map(({ choice }) => choice)[0] ?? []
  )
}

/** Whether the columns or rows fit side by side in this order as well as they do in the picture. */
function hasNoSeam(
  picture: Picture,
  order: readonly number[],
  along: Along,
  { long, lines }: { readonly long: number; readonly lines: number },
): boolean {
  const jumps = jumpsAtEdges(picture, newNeighbours(order), { along, long })
  return jumps.reduce((sum: number, { at }: Jump) => sum + at.length, 0) <= lines * MAY_JUMP
}

/** A column with a window, and a plain one. */
export interface LikelyTurns {
  readonly window: number
  readonly wall: number
}

/** So many more changes of colour than a plain wall has a column with a window in it. */
const BUSY_AS_A_WINDOW = 8

/**
 * A column with a window and one of plain wall that can take turns as the house gets wider: window, wall, window. `null`
 * where there is no window, no plain wall, or a seam between the two. `never` has the door.
 */
export function likelyTurns(picture: Picture, tile: Size, never: readonly number[] = []): LikelyTurns | null {
  const { columns } = tilesIn(picture, tile)
  const size = { long: tile.width, lines: picture.height }
  const areas = range(columns).map((x) => ({ x: x * tile.width, y: 0, width: tile.width, height: picture.height }))
  const changes = areas.map((area) => changesIn(picture, area))
  // Corners fit, air beside air, and make two houses of it.
  const free = range(columns).filter((x) => x > 0 && x < columns - 1 && !never.includes(x))
  const pairs = free.flatMap((window) =>
    free
      .filter((wall) => changes[window] >= changes[wall] + BUSY_AS_A_WINDOW)
      .map((wall) => ({ window, wall }))
      .filter((turns) => hasNoSeam(picture, inTurns(columns, turns), 'columns', size)),
  )
  return (
    pairs.toSorted(
      (a, b) => changes[a.wall] - changes[b.wall] || Math.abs(a.wall - a.window) - Math.abs(b.wall - b.window),
    )[0] ?? null
  )
}

/** What one sees of so many columns where wall and window came once more, right behind the window. */
const inTurns = (columns: number, { window, wall }: LikelyTurns): number[] =>
  range(columns).flatMap((x) => (x === window ? [window, wall, window] : [x]))

/** What one sees of `all` where `chosen` is there twice; those side by side come as one. */
const twice = (all: number, chosen: readonly number[]): number[] =>
  range(all).flatMap((at) => {
    if (!chosen.includes(at)) return [at]
    if (chosen.includes(at - 1)) return []
    const block = range(all - at).map((i) => at + i)
    const end = block.findIndex((one) => !chosen.includes(one))
    const own = end < 0 ? block : block.slice(0, end)
    return [...own, ...own]
  })

/**
 * A piece for a picture where no column fits: a line of dots at `x`, pulled over `width` of them. Put in beside that
 * line it fits on both sides, as often as it comes, because all that changes in it changes from top to bottom.
 */
export function pulledLine(
  { data, width: across, height, stride = across * 4 }: Picture,
  x: number,
  width: number,
): Picture {
  const pulled = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    const dot = data.subarray(y * stride + x * 4, y * stride + x * 4 + 4)
    for (let at = 0; at < width; at++) pulled.set(dot, (y * width + at) * 4)
  }
  return { data: pulled, width, height }
}

interface AreaOfPicture extends Size {
  readonly x: number
  readonly y: number
}

/** How often the colour changes inside `area`, along its rows or its columns. */
function changesIn(picture: Picture, { x, y, width, height }: AreaOfPicture, along: Along = 'columns'): number {
  const isAcross = along === 'columns'
  const [long, lines] = isAcross ? [width, height] : [height, width]
  let changes = 0
  for (let line = 0; line < lines; line++) {
    const colour = (at: number) =>
      isAcross ? colourAt(picture, x + at, y + line) : colourAt(picture, x + line, y + at)
    for (let at = 1; at < long; at++) if (colour(at) !== colour(at - 1)) changes++
  }
  return changes
}

/** The air beside a roof comes again without an edge, and nobody wants more of it. */
function isEmpty(picture: Picture, { x, y, width, height }: AreaOfPicture): boolean {
  return range(height).every((dy) => range(width).every((dx) => colourAt(picture, x + dx, y + dy) === null))
}

const tilesIn = ({ width, height }: Picture, tile: Size) => ({
  columns: Math.floor(width / tile.width),
  rows: Math.floor(height / tile.height),
})
const range = (length: number) => Array.from({ length }, (_, i) => i)
