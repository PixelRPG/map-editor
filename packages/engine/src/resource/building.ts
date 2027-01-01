/**
 * Buildings that are as big as somebody pulls them. A building is told by a
 * drawing that has each of its columns and rows once, and by which of them
 * repeat; {@link buildingStamp} makes a piece of a map of it in any size. Pure
 * data and arithmetic, for the map, a preview and the assistant alike.
 */

import type { MapPiece, PieceLayer, PieceStamp } from './tile-stamp.ts'

/** A cell of a drawing without a tile. */
export const NO_TILE = -1

/** A part that can have another colour: the same tiles in the same order, one list for each colour. The drawing has the first. */
export interface BuildingColours {
  readonly id: string
  readonly tiles: readonly (readonly number[])[]
}

/** How one sheet makes a building. Its numbers are tiles of that sheet, or {@link NO_TILE}. */
export interface BuildingPlan {
  readonly id: string
  /** From the lowest to the highest, row by row: every column and row the building can have, once. */
  readonly tiles: readonly (readonly (readonly number[])[])[]
  /**
   * One is in it and not before it: its lowest drawing is the floor, all over it, and what stands on
   * the floor is a wall. At {@link door} the wall is open, with a door in it or as a mere `gap`.
   */
  readonly inside?: 'door' | 'gap'
  /** How many rows at the top are above the hero. */
  readonly above?: number
  /** The columns and rows the smallest one has; absent = all. */
  readonly columns?: readonly number[]
  readonly rows?: readonly number[]
  /** The columns that come in together each time it gets wider; those side by side repeat as a block. */
  readonly wider?: readonly number[]
  /** The rows that come in one after the other as it gets taller, over and over. */
  readonly taller?: readonly number[]
  /** The cell of the drawing where the door stands. Of a column that repeats it is the middle one, or the one left of it. */
  readonly door?: { readonly x: number; readonly y: number }
  /**
   * Something in every second column of these rows, the same on both sides of the door: a window in a
   * wall, or what lies on a counter. Of several each comes after the other. `among` = counted only in
   * these columns of the drawing; absent = in all.
   */
  readonly windows?: {
    readonly tiles: readonly number[]
    readonly rows: readonly number[]
    readonly among?: readonly number[]
  }
  /** Tiles that take turns wherever the drawing has one of them, so that a long row does not repeat itself. */
  readonly mixed?: readonly number[]
  readonly colours?: readonly BuildingColours[]
}

/** A building in the hand: what it takes to make it in another size. */
export interface BuildingInHand {
  readonly plan: BuildingPlan
  readonly spriteSetId: string
  /** The thing that stands in its doorway. */
  readonly doorId?: string | null
  /** Which colour each part of {@link BuildingPlan.colours} has; absent = the first. */
  readonly colours?: readonly number[]
}

export interface BuildingSize {
  readonly columns: number
  readonly rows: number
}

/** What the brush holds while it is a building: a piece in its smallest size that knows how to grow. */
export type BuildingStamp = PieceStamp & {
  readonly building: BuildingInHand
  /** The cell its door is in, or the gap one walks through, counted from the top left. */
  readonly doorway?: { readonly x: number; readonly y: number }
}

/** Whether a door belongs in it: a market stall has no place for one, and into a cave one just walks. */
export const hasDoor = ({ door, inside }: BuildingPlan): boolean => !!door && inside !== 'gap'

const range = (length: number) => Array.from({ length }, (_, i) => i)
const allColumns = ({ tiles }: BuildingPlan) => range(tiles[0]?.[0]?.length ?? 0)
const allRows = ({ tiles }: BuildingPlan) => range(tiles[0]?.length ?? 0)

export function smallestSize(plan: BuildingPlan): BuildingSize {
  return { columns: (plan.columns ?? allColumns(plan)).length, rows: (plan.rows ?? allRows(plan)).length }
}

/** The size nearest to `wanted` the building can have: not bigger than that, and not smaller than its smallest. */
export function buildingSize(plan: BuildingPlan, wanted: BuildingSize): BuildingSize {
  const least = smallestSize(plan)
  const step = plan.wider?.length ?? 0
  const more = step > 0 ? Math.floor(Math.max(0, wanted.columns - least.columns) / step) * step : 0
  return {
    columns: least.columns + more,
    rows: plan.taller?.length ? Math.max(least.rows, wanted.rows) : least.rows,
  }
}

/** The column of the drawing each column of the building shows. */
function columnsOf(plan: BuildingPlan, width: number): number[] {
  const least = plan.columns ?? allColumns(plan)
  const wider = plan.wider ?? []
  const times = wider.length > 0 ? (width - least.length) / wider.length : 0
  return allColumns(plan).flatMap((column) => {
    if (!wider.includes(column)) return least.includes(column) ? [column] : []
    // Its block goes in where it begins.
    if (wider.includes(column - 1)) return []
    const block = range(wider.length)
      .map((i) => column + i)
      .filter((_next, i, all) => all.slice(0, i + 1).every((one) => wider.includes(one)))
    const often = range(times).flatMap(() => block)
    // Once it is there as in the smallest size, where a part of the block may not be.
    const own = block.filter((one) => least.includes(one))
    return own[0] === column ? [...often, ...own] : [...own, ...often]
  })
}

/** The row of the drawing each row of the building shows. */
function rowsOf(plan: BuildingPlan, height: number): number[] {
  const least = plan.rows ?? allRows(plan)
  const taller = plan.taller ?? []
  const added = range(height - least.length).map((i) => taller[i % taller.length])
  return [...least, ...added].sort((a, b) => a - b)
}

/** The columns with a window: every second one, the same from both sides, and with an even width none beside the middle. */
function windowColumns(width: number): number[] {
  if (width < 3) return []
  if (width === 3) return [0, 2]
  if (width % 2 === 1) return range(width).filter((x) => x % 2 === 1)
  const left = range(width / 2 - 1).filter((x) => x % 2 === (width % 4 === 0 ? 0 : 1))
  return [...left, ...left.map((x) => width - 1 - x)]
}

/** The middle one of the places where `wanted` is, or the one left of the middle. */
const middleOf = (shown: readonly number[], wanted: number): number => {
  const places = shown.flatMap((one, at) => (one === wanted ? [at] : []))
  return places[Math.floor((places.length - 1) / 2)] ?? -1
}

/** Which of the tiles that take turns is at a place: no two beside or below each other are the same. */
const turnAt = (tiles: readonly number[], x: number, y: number) => tiles[(x * 2 + y) % tiles.length]

/** What of its drawing a building shows in a size: for each column and row the one of the drawing, and where its door is. */
export interface DrawnSize extends BuildingSize {
  readonly across: readonly number[]
  readonly down: readonly number[]
  readonly door?: { readonly x: number; readonly y: number }
}

/** `plan` in the size nearest to `wanted`. */
export function drawnSize(plan: BuildingPlan, wanted: BuildingSize): DrawnSize {
  const size = buildingSize(plan, wanted)
  const [across, down] = [columnsOf(plan, size.columns), rowsOf(plan, size.rows)]
  const door = plan.door && { x: middleOf(across, plan.door.x), y: middleOf(down, plan.door.y) }
  return { ...size, across, down, ...(door ? { door } : {}) }
}

/** The building as a piece of a map, in the size nearest to `wanted`; without one in its smallest. */
export function buildingStamp(building: BuildingInHand, wanted: BuildingSize = { columns: 0, rows: 0 }): BuildingStamp {
  const { plan, spriteSetId, doorId, colours = [] } = building
  const { columns, rows, across, down, door } = drawnSize(plan, wanted)
  const inColour = new Map(
    (plan.colours ?? []).flatMap(({ tiles }, part) => tiles[0].map((tile, i) => [tile, tiles[colours[part] ?? 0][i]])),
  )
  const { windows, mixed = [] } = plan
  const among = across.flatMap((column, x) => (windows?.among?.includes(column) === false ? [] : [x]))
  const windowAt = new Map(
    windowColumns(among.length)
      .toSorted((a, b) => a - b)
      .map((at, i) => [among[at], windows?.tiles[i % windows.tiles.length]]),
  )
  const cells = down.flatMap((row, y) =>
    across.map((column, x) => {
      const isOpen = plan.inside && x === door?.x && y === door.y
      const drawn = isOpen ? plan.tiles.slice(0, 1) : plan.tiles
      const stack = drawn.map((layer) => layer[row][column]).filter((tile) => tile !== NO_TILE)
      const own = stack
        .map((tile) => (mixed.includes(tile) ? turnAt(mixed, x, y) : tile))
        .map((tile) => inColour.get(tile) ?? tile)
      const window = windows?.rows.includes(row) ? windowAt.get(x) : undefined
      const isAbove = row < (plan.above ?? 0)
      // One walks behind it, whatever the sheet says of the tile elsewhere.
      const open = isAbove ? { solid: false } : {}
      const all = window === undefined ? own : [...own, window]
      return { isAbove, stack: all.map((spriteId) => ({ spriteSetId, spriteId, ...open })) }
    }),
  )
  const layer = (plane: PieceLayer['plane'], above: boolean): PieceLayer => ({
    layerId: '',
    plane,
    level: 0,
    cells: cells.map(({ isAbove, stack }) => (isAbove === above ? stack : [])),
  })
  // From no map: every map lays it by the heights of its own layers, and gives the tiles their numbers.
  const piece: MapPiece = {
    mapId: '',
    layers: [layer('ground', false), ...(plan.above ? [layer('overlay', true)] : [])],
    ...(door && doorId && hasDoor(plan)
      ? {
          things: [
            {
              layerId: '',
              plane: 'hero' as const,
              level: 0,
              ...door,
              placement: { id: 'door', layerId: '', tileX: door.x, tileY: door.y, defId: doorId },
            },
          ],
        }
      : {}),
  }
  return { columns, rows, spriteIds: cells.map(() => 0), piece, building, ...(door ? { doorway: door } : {}) }
}

/** Every tile of its sheet the building may show, in all its colours. */
export function tilesOfBuilding({ tiles, windows, mixed = [], colours = [] }: BuildingPlan): number[] {
  const all = [...tiles.flat(2), ...(windows?.tiles ?? []), ...mixed, ...colours.flatMap((part) => part.tiles.flat())]
  return [...new Set(all)].filter((tile) => tile !== NO_TILE)
}
