import { blockedTiles, mapLeft, type MapResource, mapTop, tileKey } from '@pixelrpg/engine'

/** A door as `collectAtlasTeleports` reads it. */
interface Door {
  readonly from: string
  readonly to: string | null
  readonly tx: number
  readonly ty: number
  readonly placementId: string
  readonly label: string
}

/** A door that puts the hero into a wall. They can walk out of it where the map has free ground. */
export interface ArrivalInWall {
  readonly mapId: string
  readonly placementId: string
  readonly name: string
  /** The map is solid all over and no door leads away: the hero stays there for ever. */
  readonly isForEver: boolean
}

/**
 * Every door whose arrival tile is a wall all over. A tile that is only partly
 * blocked is left out: the hero may well stand beside the trunk.
 *
 * Reads each map once, however many doors lead there.
 */
export function arrivalsInWalls(doors: readonly Door[], maps: ReadonlyMap<string, MapResource>): ArrivalInWall[] {
  const byTarget = Map.groupBy(doors, ({ to }) => to)
  const stuck = new Map<Door, boolean>()
  for (const [to, arriving] of byTarget) {
    const map = to === null ? undefined : maps.get(to)
    if (!map?.mapData) continue
    const walls = blockedTiles(
      map,
      arriving.map(({ tx, ty }) => ({ tileX: tx, tileY: ty })),
    )
    const inWall = arriving.filter(({ tx, ty }) => walls.get(tileKey(tx, ty)) === 'whole')
    if (inWall.length === 0) continue
    const isForEver = !doors.some(({ from }) => from === to) && isSolidAllOver(map)
    for (const door of inWall) stuck.set(door, isForEver)
  }
  return doors.flatMap((door) => {
    const isForEver = stuck.get(door)
    if (isForEver === undefined) return []
    return [{ mapId: door.from, placementId: door.placementId, name: door.label, isForEver }]
  })
}

function isSolidAllOver(map: MapResource): boolean {
  const { columns, rows } = map.mapData
  const tiles = Array.from({ length: columns * rows }, (_, i) => ({
    tileX: mapLeft(map.mapData) + (i % columns),
    tileY: mapTop(map.mapData) + Math.floor(i / columns),
  }))
  const walls = blockedTiles(map, tiles)
  return tiles.every(({ tileX, tileY }) => walls.get(tileKey(tileX, tileY)) === 'whole')
}
