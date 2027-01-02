/**
 * What a map does when its edges move: which cells come and go, and how its
 * things, zones and tiles come to fit the new edges.
 */

import type { LayerData, MapData, ObjectPlacement, SpriteDataMap } from '../types/data/index.ts'
import { forgetTaken, isThingTaken } from './friends-work.ts'
import {
  boundsOf,
  isInBounds,
  type MapBounds,
  type MapCell,
  mapBottom,
  mapLeft,
  mapRight,
  mapTop,
  nearestInBounds,
} from './map-bounds.ts'
import { type MapContent, type PackedTiles, runsInside, unpackTiles } from './map-cut.ts'
import { copyTileSprite, parseShadowCoordKey, shadowCoordKey, type TileSprite } from './map-editor-shadow.service.ts'
import type { TileHistory } from './tile-history.ts'
import { addCells, sharedCells, unzonedCells } from './zone-cells.ts'

/** What lies on some cells of a layer, by their key. */
export type CellStacks = Map<string, readonly TileSprite[]>

export function setBounds(map: MapData, bounds: MapBounds): void {
  const { columns, rows, origin } = boundsOf(bounds)
  map.columns = columns
  map.rows = rows
  if (origin) map.origin = { ...origin }
  else delete map.origin
}

/** The cells of `bounds` that are not in `other`. */
export function cellsOutside(bounds: MapBounds, other: MapBounds): MapCell[] {
  const cells: MapCell[] = []
  for (let y = mapTop(bounds); y < mapBottom(bounds); y++) {
    for (let x = mapLeft(bounds); x < mapRight(bounds); x++) if (!isInBounds(other, x, y)) cells.push({ x, y })
  }
  return cells
}

/**
 * Make everything on `map` fit its new edges, with `brought` and what was painted there on the cells that are
 * new since it had the edges `before`.
 */
export function settleOn(
  map: MapData,
  before: MapBounds,
  brought: ReadonlyMap<string, CellStacks>,
  history: TileHistory,
): void {
  const isNew = (x: number, y: number) => isInBounds(map, x, y) && !isInBounds(before, x, y)
  for (const layer of map.layers) settleLayer(layer, map, isNew, new Map(brought.get(layer.id)), history)
  map.objectPlacements = map.objectPlacements?.map((thing) => {
    if (isInBounds(map, thing.tileX, thing.tileY)) return thing
    const { x, y } = nearestInBounds(map, thing.tileX, thing.tileY)
    return { ...thing, tileX: x, tileY: y }
  })
  map.zones = map.zones?.map((zone) => ({ ...zone, cells: runsInside(zone.cells, map) }))
  if (!map.objectPlacements) delete map.objectPlacements
  if (!map.zones) delete map.zones
}

function settleLayer(
  layer: LayerData,
  map: MapBounds,
  isNew: (x: number, y: number) => boolean,
  stacks: CellStacks,
  history: TileHistory,
): void {
  for (const cell of history.cellsOf(layer.id)) {
    if (!isNew(cell.tileX, cell.tileY)) continue
    const key = shadowCoordKey(cell.tileX, cell.tileY)
    history.setMissingGround(cell, stacks.get(key) ?? [])
    stacks.set(key, history.shown(cell) ?? [])
  }
  const sprites: SpriteDataMap[] = (layer.sprites ?? []).filter(({ x, y }) => isInBounds(map, x, y) && !isNew(x, y))
  for (const [key, stack] of stacks) {
    const { tileX: x, tileY: y } = parseShadowCoordKey(key)
    if (!isNew(x, y)) continue
    for (const sprite of stack) sprites.push({ x, y, ...copyTileSprite(sprite) })
  }
  if (sprites.length > 0 || layer.sprites) layer.sprites = sprites
}

/**
 * In the order they had; what is new since comes last. Not what was on a layer
 * that is gone by now, nor what somebody deleted or an undo took off the map:
 * whoever made the cut may not have heard of that yet.
 */
export function putThingsBack(map: MapData, gone: MapContent | undefined): void {
  const things = map.objectPlacements ?? []
  const there = new Set(things.map(({ id }) => id))
  const layers = new Set(map.layers.map(({ id }) => id))
  const back = (gone?.things ?? []).filter(
    (thing) => !there.has(thing.id) && layers.has(thing.layerId) && !isThingTaken(map, thing),
  )
  for (const { id } of back) forgetTaken(map, { thingId: id })
  if (back.length === 0) return
  const places = new Map(gone?.order?.map((id, place) => [id, place]))
  const placeOf = ({ id }: ObjectPlacement) => places.get(id) ?? places.size
  map.objectPlacements = [...things, ...back].sort((a, b) => placeOf(a) - placeOf(b))
}

/** Zones of the cut that still are there get their cells again, but for those somebody has given to another one. */
export function putZonesBack(map: MapData, gone: MapContent | undefined, added: readonly MapCell[]): void {
  const runs = addCells(
    [],
    added.map(({ x, y }) => [y, x, x] as const),
  )
  for (const { zoneId, cells } of gone?.zones ?? []) {
    const back = unzonedCells(map, sharedCells(cells, runs))
    map.zones = map.zones?.map((zone) => (zone.id === zoneId ? { ...zone, cells: addCells(zone.cells, back) } : zone))
  }
}

/** The packed cells by their key, or those of them in `wanted`. */
export function stacksOf(packed: PackedTiles, wanted?: ReadonlySet<string>): CellStacks {
  const stacks: CellStacks = new Map()
  for (const { x, y, stack } of unpackTiles(packed)) {
    const key = shadowCoordKey(x, y)
    if (!wanted || wanted.has(key)) stacks.set(key, stack)
  }
  return stacks
}
