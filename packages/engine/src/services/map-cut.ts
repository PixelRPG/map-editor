import type { LayerData, MapData, ObjectPlacement, ZoneRun } from '../types/data/index.ts'
import { DEFAULT_LAYER_PLANE } from '../types/data/LayerData.ts'
import { isInBounds, type MapBounds, mapBottom, mapLeft, mapRight, mapTop } from './map-bounds.ts'
import { copyTileSprite, parseShadowCoordKey, shadowCoordKey, type TileSprite } from './map-editor-shadow.service.ts'

/** Cells side by side that hold the same: `[index in stacks, row, first column, last column]`. */
export type StackRun = readonly [stack: number, row: number, first: number, last: number]

/** The tiles of one layer, small enough to keep and to send: a cut can take a hundred thousand of them. */
export interface PackedTiles {
  layerId: string
  /** Each different pile of sprites once. */
  stacks: TileSprite[][]
  runs: StackRun[]
}

/** What lies on a part of a map. */
export interface MapContent {
  tiles: PackedTiles[]
  things: ObjectPlacement[]
  /** The ids of all things there were, in their order, if some of them went. */
  order?: string[]
  zones: { zoneId: string; cells: ZoneRun[] }[]
}

/** The tile that new cells of a map get, and the layer it lies on. */
export interface MapFill {
  layerId: string
  sprite: TileSprite
}

/** All that lies outside of `bounds`: what goes when the map is cut to them. Reads the map's data, not its shadow. */
export function contentOutside(map: MapData, bounds: MapBounds): MapContent {
  const things = (map.objectPlacements ?? []).filter(({ tileX, tileY }) => !isInBounds(bounds, tileX, tileY))
  return {
    tiles: map.layers
      .map((layer) => packTiles(layer, (x, y) => !isInBounds(bounds, x, y)))
      .filter(({ runs }) => runs.length > 0),
    things,
    ...(things.length > 0 ? { order: map.objectPlacements?.map(({ id }) => id) } : {}),
    zones: (map.zones ?? [])
      .map(({ id, cells }) => ({ zoneId: id, cells: runsOutside(cells, bounds) }))
      .filter(({ cells }) => cells.length > 0),
  }
}

/** The tiles of a layer, or those of them that lie where `isWanted` says. */
export function packTiles(layer: LayerData, isWanted: (x: number, y: number) => boolean = () => true): PackedTiles {
  const cells = new Map<string, TileSprite[]>()
  for (const sprite of layer.sprites ?? []) {
    const { x, y } = sprite
    if (!isWanted(x, y)) continue
    const key = shadowCoordKey(x, y)
    const stack = cells.get(key)
    if (stack) stack.push(copyTileSprite(sprite))
    else cells.set(key, [copyTileSprite(sprite)])
  }
  return packStacks(layer.id, cells)
}

/** `cells` by their `"x,y"` key. */
export function packStacks(layerId: string, cells: ReadonlyMap<string, readonly TileSprite[]>): PackedTiles {
  const stacks: TileSprite[][] = []
  const known = new Map<string, number>()
  const runs: [number, number, number, number][] = []
  const sorted = [...cells]
    .filter(([, stack]) => stack.length > 0)
    .map(([key, stack]) => ({ ...parseShadowCoordKey(key), stack }))
    .sort((a, b) => a.tileY - b.tileY || a.tileX - b.tileX)
  for (const { tileX: x, tileY: y, stack } of sorted) {
    const key = JSON.stringify(stack)
    const index = known.get(key) ?? stacks.push([...stack]) - 1
    known.set(key, index)
    const open = runs.at(-1)
    if (open && open[0] === index && open[1] === y && open[3] === x - 1) open[3] = x
    else runs.push([index, y, x, x])
  }
  return { layerId, stacks, runs }
}

/** The packed cells one by one. */
export function* unpackTiles({ stacks, runs }: PackedTiles): Generator<{ x: number; y: number; stack: TileSprite[] }> {
  for (const [index, y, first, last] of runs) {
    const stack = stacks[index]
    if (stack) for (let x = first; x <= last; x++) yield { x, y, stack }
  }
}

/** The part of `cells` that is on the map. */
export function runsInside(cells: readonly ZoneRun[], bounds: MapBounds): ZoneRun[] {
  return cells.flatMap(([row, first, last]): ZoneRun[] => {
    const from = Math.max(first, mapLeft(bounds))
    const to = Math.min(last, mapRight(bounds) - 1)
    return row < mapTop(bounds) || row >= mapBottom(bounds) || from > to ? [] : [[row, from, to]]
  })
}

function runsOutside(cells: readonly ZoneRun[], bounds: MapBounds): ZoneRun[] {
  return cells.flatMap(([row, first, last]): ZoneRun[] => {
    if (row < mapTop(bounds) || row >= mapBottom(bounds)) return [[row, first, last]]
    const left: ZoneRun = [row, first, Math.min(last, mapLeft(bounds) - 1)]
    const right: ZoneRun = [row, Math.max(first, mapRight(bounds)), last]
    return [left, right].filter(([, from, to]) => from <= to)
  })
}

/**
 * What new cells of this map get, so that there is no hole: its floor. A map
 * that names none gets the commonest tile of its lowest ground layer, if that
 * layer has a tile everywhere; one with holes of its own gets nothing.
 */
export function fillOf(map: MapData): MapFill | null {
  const { floor } = map
  if (floor && map.layers.some(({ id }) => id === floor.layerId)) {
    return { layerId: floor.layerId, sprite: { spriteSetId: floor.spriteSetId, spriteId: floor.spriteId } }
  }
  const lowest = map.layers.find(({ plane = DEFAULT_LAYER_PLANE }) => plane === 'ground')
  if (!lowest?.sprites) return null
  const covered = new Set<string>()
  const counts = new Map<string, { sprite: TileSprite; count: number }>()
  for (const { x, y, spriteSetId, spriteId } of lowest.sprites) {
    const key = shadowCoordKey(x, y)
    if (covered.has(key) || !isInBounds(map, x, y)) continue
    covered.add(key)
    const tile = `${spriteSetId}#${spriteId}`
    const entry = counts.get(tile) ?? { sprite: { spriteSetId, spriteId }, count: 0 }
    entry.count++
    counts.set(tile, entry)
  }
  if (covered.size < map.columns * map.rows) return null
  const [commonest] = [...counts.values()].sort((a, b) => b.count - a.count)
  return commonest ? { layerId: lowest.id, sprite: commonest.sprite } : null
}
