import {
  blockedTiles,
  type EntityDefinition,
  type GameProjectData,
  getComponentData,
  type MapResource,
  resolvePlacementDefinition,
  tileKey,
} from '@pixelrpg/engine'
import type { DoorSide, Tile } from '@pixelrpg/gjs'

type Library = GameProjectData['entityLibrary']

/** Where a hero can come out next to `tile` of `map`: nothing painted or placed there is in the way. */
export function standingRoom(map: MapResource, library: Library, tile: Tile): DoorSide {
  const taken = new Set(thingsOn(map, library, tile).flatMap(([key, thing]) => (isInTheWay(thing) ? [key] : [])))
  const walls = blockedTiles(map, around(tile))
  return side(map, tile, (key) => !taken.has(key) && !walls.has(key))
}

/**
 * Where the door `definition` can be put next to `tile` of `map`: on nobody
 * else's tile. One that opens by a press may stand in a wall, as doors do; one
 * to walk onto may not.
 */
export function doorRoom(map: MapResource, library: Library, tile: Tile, definition: EntityDefinition): DoorSide {
  const taken = new Set(thingsOn(map, library, tile).map(([key]) => key))
  const opensByPress = getComponentData(definition, 'trigger')?.on === 'action-button'
  const walls = opensByPress ? new Map() : blockedTiles(map, around(tile))
  return side(map, tile, (key) => !taken.has(key) && !walls.has(key))
}

function side({ mapData: { columns, rows } }: MapResource, tile: Tile, fits: (key: string) => boolean): DoorSide {
  return { tile, bounds: { columns, rows }, fits: ({ x, y }) => fits(tileKey(x, y)) }
}

function around({ x, y }: Tile): { tileX: number; tileY: number }[] {
  return [
    { tileX: x, tileY: y - 1 },
    { tileX: x, tileY: y + 1 },
    { tileX: x - 1, tileY: y },
    { tileX: x + 1, tileY: y },
  ]
}

function thingsOn(map: MapResource, library: Library, tile: Tile): [string, EntityDefinition | null][] {
  const near = new Set(around(tile).map(({ tileX, tileY }) => tileKey(tileX, tileY)))
  return (map.mapData.objectPlacements ?? []).flatMap((placement) => {
    const key = tileKey(placement.tileX, placement.tileY)
    return near.has(key) ? [[key, resolvePlacementDefinition(placement, library ?? [])]] : []
  })
}

/** Something solid, or something that goes off as soon as the hero stands there. */
function isInTheWay(thing: EntityDefinition | null): boolean {
  if (!thing) return false
  const collision = getComponentData(thing, 'collision')
  if (collision && collision.blocking !== false) return true
  const on = getComponentData(thing, 'trigger')?.on
  return on !== undefined && on !== 'action-button'
}
