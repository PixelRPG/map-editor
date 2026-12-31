import {
  blockedTiles,
  boundsOf,
  type EntityDefinition,
  type GameProjectData,
  getComponentData,
  type MapData,
  type MapResource,
  type ObjectPlacement,
  resolvePlacementDefinition,
  sameJsonValue,
  tileKey,
} from '@pixelrpg/engine'
import type { DoorLink, DoorSide, DoorTeleport, Tile } from '@pixelrpg/gjs'
import { readDoorTeleport } from '@pixelrpg/gjs/door-target'
import { pairDistance } from '@pixelrpg/gjs/map-connections'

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

/** Something solid, or something that goes off as soon as the hero stands there. "near" is not about the one tile. */
export function isInTheWay(thing: EntityDefinition | null): boolean {
  if (!thing) return false
  const collision = getComponentData(thing, 'collision')
  if (collision && collision.blocking !== false) return true
  const on = getComponentData(thing, 'trigger')?.on
  return on !== undefined && on !== 'action-button' && on !== 'near'
}

/** As far as a door back is from the tile one arrives at, and the tile it leads to from the door (`planDoorBack`). */
const BESIDE = 1

/**
 * The way back that was laid with where `door` leads now, on the map it leads
 * to: beside the arrival, and leading beside the door. Only one the app laid
 * for sure: placed by the app, never changed, and but for where it leads a copy
 * of the door. Two doors somebody made to lead to each other stand there just
 * so, so a door that is not from the library has none, and of two nobody can say.
 */
export function wayBackOf(
  door: {
    readonly mapId: string
    readonly tile: Tile
    readonly definition: EntityDefinition
    readonly teleport: DoorTeleport
    readonly libraryId?: string | null
  },
  map: MapResource | null | undefined,
): PlacedThing | null {
  const { targetTileX: x, targetTileY: y } = door.teleport
  if (!map?.mapData || !door.libraryId || x === undefined || y === undefined) return null
  const found = (map.mapData.objectPlacements ?? []).filter(({ id, inline, overrides, tileX, tileY }) => {
    if (inline?.id !== id || overrides || !isCopyOf(inline, door.definition)) return false
    const back = getComponentData(inline, 'teleport')
    const { targetMapId, targetTileX: toX, targetTileY: toY } = (back ?? {}) as DoorTeleport
    if (targetMapId !== door.mapId || toX === undefined || toY === undefined) return false
    return isBeside({ x: tileX, y: tileY }, { x, y }) && isBeside({ x: toX, y: toY }, door.tile)
  })
  return found.length === 1 ? { mapId: map.mapData.id, placement: found[0] } : null
}

type NamedDoor = PlacedThing & { readonly name: string }

/**
 * A door on `map` that leads to `mapId`, whoever put it there and wherever on
 * that map it leads. A second one beside it would be a way nobody asked for:
 * past the locked gate, or in the middle of a room. `without` is about to go.
 */
export function doorTo(
  mapId: string,
  map: MapResource | null | undefined,
  library: Library,
  without?: string,
): NamedDoor | null {
  return doorsTo(mapId, map, library).find(({ placement }) => placement.id !== without) ?? null
}

/** All doors on `map` that lead to `mapId`, another one. */
export function doorsTo(mapId: string, map: MapResource | null | undefined, library: Library): NamedDoor[] {
  // Between two floors of one map every door leads "back here".
  if (!map?.mapData || map.mapData.id === mapId) return []
  const { id, objectPlacements = [] } = map.mapData
  return objectPlacements.flatMap((placement) => {
    const link = linkOf(id, placement, library)
    return link?.to === mapId ? [{ mapId: id, placement, name: link.name }] : []
  })
}

/** The door `placement` on `mapId` with where it leads; `null` for one that leads nowhere, and for no door. */
function linkOf(mapId: string, placement: ObjectPlacement, library: Library): (DoorLink & { name: string }) | null {
  const thing = resolvePlacementDefinition(placement, library ?? [])
  const { targetMapId, targetTileX: tx, targetTileY: ty } = readDoorTeleport(thing?.components) ?? {}
  if (!targetMapId || tx === undefined || ty === undefined) return null
  const name = thing?.name ?? ''
  return { from: mapId, fx: placement.tileX, fy: placement.tileY, to: targetMapId, tx, ty, label: '', name }
}

/**
 * The door that was the way back of `gone`, a door that was just deleted: it
 * still leads to where that one stood. `null` when it leads to another door
 * there as well, and for a door that never had one.
 */
export function doorLeftBehind(gone: PlacedThing, maps: readonly MapData[], library: Library): PlacedThing | null {
  const was = linkOf(gone.mapId, gone.placement, library)
  const other = was && maps.find(({ id }) => id === was.to)
  if (!was || !other) return null
  const left = (other.objectPlacements ?? []).flatMap((placement) => {
    const link = linkOf(other.id, placement, library)
    const distance = link && pairDistance(was, link)
    return link && distance !== null ? [{ placement, link, distance }] : []
  })
  const [nearest] = left.sort((a, b) => a.distance - b.distance)
  if (!nearest) return null
  const here = maps.find(({ id }) => id === gone.mapId)?.objectPlacements ?? []
  const isStillUsed = here.some((placement) => {
    const link = placement.id === nearest.placement.id ? null : linkOf(gone.mapId, placement, library)
    return link !== null && pairDistance(link, nearest.link) !== null
  })
  return isStillUsed ? null : { mapId: other.id, placement: nearest.placement }
}

/** Whether both are the same door, wherever they lead. */
function isCopyOf(one: EntityDefinition, other: EntityDefinition): boolean {
  const but = (door: EntityDefinition) => ({
    ...door,
    id: '',
    components: door.components.filter(({ type }) => type !== 'teleport'),
  })
  return sameJsonValue(but(one), but(other))
}

export function isBeside(a: Tile, b: Tile): boolean {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === BESIDE
}
