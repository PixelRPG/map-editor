import { blockedTiles, boundsOf, type GameProjectData, isInBounds, type MapResource, tileKey } from '@pixelrpg/engine'
import type { Tile } from '@pixelrpg/gjs'

import { isInTheWay, thingsOn } from './door-sides.ts'

/** A gap between trees that somebody could stand in and not get out of is smaller than this. */
const ROOM_TO_WALK = 9

/**
 * The tile a hero sent to `tile` can stand on: that one, or the nearest free
 * one. Only a tile with some room around it is taken for it, since between two
 * rows of trees they would be shut in, and one with nothing above it, since
 * under a treetop nobody would see them. `without` is a thing that is about to
 * go. A map with nothing free at all leaves it at `tile`.
 *
 * What blocks a tile only in part does not count for the tile itself, as in the
 * Checkup (`arrivals-in-walls.ts`): there is room beside a trunk.
 */
export function freeArrival(
  map: MapResource,
  library: GameProjectData['entityLibrary'],
  tile: Tile,
  without?: string,
): Tile {
  const bounds = boundsOf(map.mapData)
  const { x: left = 0, y: top = 0 } = map.mapData.origin ?? {}
  const tiles = Array.from({ length: bounds.columns * bounds.rows }, (_, i) => ({
    x: left + (i % bounds.columns),
    y: top + Math.floor(i / bounds.columns),
  }))
  const things = thingsOn(map, library, new Set(tiles.map(({ x, y }) => tileKey(x, y))), without)
  const taken = new Set(things.flatMap(([key, thing]) => (isInTheWay(thing) ? [key] : [])))
  const walls = blockedTiles(
    map,
    tiles.map(({ x, y }) => ({ tileX: x, tileY: y })),
  )
  const isOpen = ({ x, y }: Tile): boolean => isInBounds(bounds, x, y) && !taken.has(tileKey(x, y))
  if (isOpen(tile) && walls.get(tileKey(tile.x, tile.y)) !== 'whole') return tile

  const isFree = (at: Tile): boolean => isOpen(at) && !walls.has(tileKey(at.x, at.y))
  const free = tiles.filter(isFree).sort((a, b) => distance(a, tile) - distance(b, tile))
  const room = roomsOf(isFree)
  const roomy = free.filter((at) => room(at) >= ROOM_TO_WALK)
  const above = underSomething(map)
  return roomy.find(({ x, y }) => !above.has(tileKey(x, y))) ?? roomy[0] ?? free[0] ?? tile
}

/** The tiles with a picture that is drawn over the hero. */
function underSomething(map: MapResource): Set<string> {
  map.syncShadowToMapData()
  const above = map.mapData.layers.filter(({ plane }) => plane === 'overlay')
  return new Set(above.flatMap(({ sprites = [] }) => sprites.map(({ x, y }) => tileKey(x, y))))
}

const distance = (a: Tile, b: Tile): number => (a.x - b.x) ** 2 + (a.y - b.y) ** 2

/** How many tiles one can walk to from a free tile, itself counted. Each room is walked once. */
function roomsOf(isFree: (tile: Tile) => boolean): (tile: Tile) => number {
  const roomOf = new Map<string, Set<string>>()
  return (start) => {
    const known = roomOf.get(tileKey(start.x, start.y))
    if (known) return known.size
    const room = new Set([tileKey(start.x, start.y)])
    const queue = [start]
    for (let at = queue.pop(); at; at = queue.pop()) {
      const { x, y } = at
      const next: Tile[] = [
        { x: x + 1, y },
        { x: x - 1, y },
        { x, y: y + 1 },
        { x, y: y - 1 },
      ]
      for (const to of next) {
        const key = tileKey(to.x, to.y)
        if (room.has(key) || !isFree(to)) continue
        room.add(key)
        queue.push(to)
      }
    }
    for (const key of room) roomOf.set(key, room)
    return room.size
  }
}
