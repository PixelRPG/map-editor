import { blockedTiles, type MapResource, tileKey } from '@pixelrpg/engine'

/** A door as `collectAtlasTeleports` reads it. */
interface Door {
  readonly from: string
  readonly to: string | null
  readonly tx: number
  readonly ty: number
  readonly placementId: string
  readonly label: string
}

/** A door that puts the hero into a wall, where they cannot get out. */
export interface ArrivalInWall {
  readonly mapId: string
  readonly placementId: string
  readonly name: string
}

/**
 * Every door whose arrival tile is a wall all over. A tile that is only partly
 * blocked is left out: the hero may well stand beside the trunk.
 *
 * Reads each map once, however many doors lead there.
 */
export function arrivalsInWalls(doors: readonly Door[], maps: ReadonlyMap<string, MapResource>): ArrivalInWall[] {
  const byTarget = Map.groupBy(doors, ({ to }) => to)
  const stuck = new Set<Door>()
  for (const [to, arriving] of byTarget) {
    const map = to === null ? undefined : maps.get(to)
    if (!map?.mapData) continue
    const walls = blockedTiles(
      map,
      arriving.map(({ tx, ty }) => ({ tileX: tx, tileY: ty })),
    )
    for (const door of arriving) if (walls.get(tileKey(door.tx, door.ty)) === 'whole') stuck.add(door)
  }
  return doors.flatMap((door) =>
    stuck.has(door) ? [{ mapId: door.from, placementId: door.placementId, name: door.label }] : [],
  )
}
