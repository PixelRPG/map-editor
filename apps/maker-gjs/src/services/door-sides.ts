import {
  blockedTiles,
  boundsOf,
  type EntityDefinition,
  type GameProjectData,
  getComponentData,
  type MapResource,
  resolvePlacementDefinition,
  tileKey,
} from '@pixelrpg/engine'
import type { DoorSide, DoorTeleport, Tile } from '@pixelrpg/gjs'

import type { PlacedThing } from './placed-things.ts'

type Library = GameProjectData['entityLibrary']

/** Where a hero can come out next to `tile` of `map`: nothing painted or placed there is in the way. */
export function standingRoom(map: MapResource, library: Library, tile: Tile): DoorSide {
  const taken = new Set(
    thingsOn(map, library, tilesBeside(tile)).flatMap(([key, thing]) => (isInTheWay(thing) ? [key] : [])),
  )
  const walls = blockedTiles(map, around(tile))
  return side(map, tile, (key) => !taken.has(key) && !walls.has(key))
}

/**
 * Where the door `definition` can be put next to `tile` of `map`: on nobody
 * else's tile. One that opens by a press may stand in a wall, as doors do; one
 * to walk onto may not. `without` is a thing that is about to go.
 */
export function doorRoom(
  map: MapResource,
  library: Library,
  tile: Tile,
  definition: EntityDefinition,
  without?: string,
): DoorSide {
  const taken = new Set(thingsOn(map, library, tilesBeside(tile), without).map(([key]) => key))
  const opensByPress = getComponentData(definition, 'trigger')?.on === 'action-button'
  const walls = opensByPress ? new Map() : blockedTiles(map, around(tile))
  return side(map, tile, (key) => !taken.has(key) && !walls.has(key))
}

function side({ mapData }: MapResource, tile: Tile, fits: (key: string) => boolean): DoorSide {
  return { tile, bounds: boundsOf(mapData), fits: ({ x, y }) => fits(tileKey(x, y)) }
}

function around({ x, y }: Tile): { tileX: number; tileY: number }[] {
  return [
    { tileX: x, tileY: y - 1 },
    { tileX: x, tileY: y + 1 },
    { tileX: x - 1, tileY: y },
    { tileX: x + 1, tileY: y },
  ]
}

function tilesBeside(tile: Tile): Set<string> {
  return new Set(around(tile).map(({ tileX, tileY }) => tileKey(tileX, tileY)))
}

/** The things on the tiles `keys`, each with its tile. */
export function thingsOn(
  map: MapResource,
  library: Library,
  keys: ReadonlySet<string>,
  without?: string,
): [string, EntityDefinition | null][] {
  return (map.mapData.objectPlacements ?? []).flatMap((placement) => {
    const key = tileKey(placement.tileX, placement.tileY)
    return keys.has(key) && placement.id !== without
      ? [[key, resolvePlacementDefinition(placement, library ?? [])]]
      : []
  })
}

/** Something solid, or something that goes off as soon as the hero stands there. */
export function isInTheWay(thing: EntityDefinition | null): boolean {
  if (!thing) return false
  const collision = getComponentData(thing, 'collision')
  if (collision && collision.blocking !== false) return true
  const on = getComponentData(thing, 'trigger')?.on
  return on !== undefined && on !== 'action-button'
}

/** As far as a door back is from the tile one arrives at, and the tile it leads to from the door (`planDoorBack`). */
const BESIDE = 1

/**
 * The way back that was laid with where `door` leads now, on the map it leads
 * to: beside the arrival, and leading beside the door. Only one the app laid,
 * which carries its own definition; one that somebody took from the library
 * and put there is theirs.
 */
export function wayBackOf(
  door: { readonly mapId: string; readonly tile: Tile; readonly teleport: DoorTeleport },
  map: MapResource | null | undefined,
): PlacedThing | null {
  const { targetTileX: x, targetTileY: y } = door.teleport
  if (!map?.mapData || x === undefined || y === undefined) return null
  const placement = map.mapData.objectPlacements?.find(({ inline, tileX, tileY }) => {
    const back = inline && getComponentData(inline, 'teleport')
    const { targetMapId, targetTileX: toX, targetTileY: toY } = (back ?? {}) as DoorTeleport
    if (targetMapId !== door.mapId || toX === undefined || toY === undefined) return false
    return isBeside({ x: tileX, y: tileY }, { x, y }) && isBeside({ x: toX, y: toY }, door.tile)
  })
  return placement ? { mapId: map.mapData.id, placement } : null
}

function isBeside(a: Tile, b: Tile): boolean {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === BESIDE
}
