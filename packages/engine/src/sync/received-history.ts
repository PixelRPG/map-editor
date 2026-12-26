import { isId, isTile, newGroundError, tilesIn } from '../commands/resize-map.check.ts'
import { ANY_MAP, isInBounds } from '../services/map-bounds.ts'
import type { PastRun, TileHistoryCopy } from '../services/tile-history-copy.ts'
import { zoneCellsError } from '../types/data/ZoneData.ts'

/**
 * How much the histories of one game may hold once unpacked, see
 * {@link historyLength}. Four people whose steps are full have 480,000 cells to
 * undo, and a map of the largest size has 262,144 cells in each layer.
 */
export const MOST_HISTORY = 8_000_000

/**
 * Why `value` is no history of tiles, or `null` when it is. It comes from
 * somebody else, and a few huge numbers would keep the app busy for ever.
 * `room`: how long it may be.
 */
export function historyCopyError(value: unknown, room = MOST_HISTORY): string | null {
  const { stacks, edits, open, covers, layers } = (value ?? {}) as { [K in keyof TileHistoryCopy]?: unknown }
  if (!Array.isArray(stacks) || !stacks.every((stack) => Array.isArray(stack) && stack.every(isTile))) {
    return 'its tiles are wrong'
  }
  if (!Array.isArray(edits) || !edits.every((edit) => typeof edit === 'string')) return 'its edits have no names'
  if (new Set(edits).size < edits.length || !isIndex(open, edits.length + 1)) return 'its edits are wrong'
  if (!Array.isArray(covers) || !covers.every((cover) => isCover(cover, edits.length))) return 'its new ground is wrong'
  if (!Array.isArray(layers) || !layers.every((layer) => isId(layer?.layerId) && Array.isArray(layer.runs))) {
    return 'its layers are wrong'
  }
  const sound = layers.every(({ runs }) => runs.every(isRunOf(edits.length, stacks.length)))
  if (!sound || new Set(layers.map(({ layerId }) => layerId)).size < layers.length) return 'its cells are wrong'
  return historyLength(value as TileHistoryCopy) <= room ? null : 'it is too long'
}

/** How many cells and tiles a sound copy has once unpacked. */
export function historyLength({ stacks, covers, layers }: TileHistoryCopy): number {
  const sum = (numbers: readonly number[]) => numbers.reduce((total, number) => total + number, 0)
  const tilesOf = (stack: number) => Math.max(1, stacks[stack]?.length ?? 0)
  const past = ([, first, last, ground, ...marks]: PastRun) =>
    (last - first + 1) * (tilesOf(ground) + sum(marks.map((number, at) => (at % 3 === 1 ? tilesOf(number) : 0))))
  const covered = ({ ground: { ground }, on, off }: TileHistoryCopy['covers'][number]) =>
    1 + (ground ? tilesIn(ground) : 0) + sum([...on, ...off].map(([, first, last]) => last - first + 1))
  return sum(covers.map(covered)) + sum(layers.map(({ runs }) => sum(runs.map(past))))
}

function isIndex(value: unknown, length: number): value is number {
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) < length
}

function isCover(value: unknown, edits: number): boolean {
  const { edit, ground, on, off } = (value ?? {}) as Partial<TileHistoryCopy['covers'][number]>
  if (!isIndex(edit, edits) || !ground || newGroundError(ground) !== null) return false
  return [on, off].every((cells) => Array.isArray(cells) && zoneCellsError(cells, ANY_MAP) === null)
}

/** A check for the runs of one layer in their order: they name no cell twice. */
function isRunOf(edits: number, stacks: number): (run: unknown) => boolean {
  let [row, column] = [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY]
  return (run) => {
    if (!Array.isArray(run) || run.length < 4 || (run.length - 4) % 3 !== 0 || !run.every(Number.isInteger))
      return false
    const [y, first, last, ground, ...past] = run as number[]
    if (first > last || y < row || (y === row && first <= column)) return false
    if (!isInBounds(ANY_MAP, first, y) || !isInBounds(ANY_MAP, last, y)) return false
    row = y
    column = last
    if (ground !== -1 && !isIndex(ground, stacks)) return false
    return past.every((number, at) => isIndex(number, [edits, stacks, 2][at % 3]))
  }
}
