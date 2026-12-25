import {
  type Command,
  type GameProjectData,
  type MapData,
  type ObjectPlacement,
  PlaceObjectCommand,
  RemoveObjectCommand,
  unreadEntriesOf,
  unreadIdOf,
} from '@pixelrpg/engine'

/** A thing of the library as it stands on a map. */
export interface PlacedThing {
  readonly mapId: string
  readonly placement: ObjectPlacement
}

/** Every place on `maps` where the thing `entityId` stands. */
export function placesOf(entityId: string, maps: readonly MapData[]): PlacedThing[] {
  return maps.flatMap(({ id, objectPlacements = [] }) =>
    objectPlacements.filter(({ defId }) => defId === entityId).map((placement) => ({ mapId: id, placement })),
  )
}

/** Takes one off its map, as it is by then; `null` when it is gone already. */
export function takingOff({ placement: { id } }: PlacedThing): (map: MapData) => Command | null {
  return (map) => {
    const placement = map.objectPlacements?.find((one) => one.id === id)
    return placement ? new RemoveObjectCommand({ placement }) : null
  }
}

/** Puts one back where it was; `null` when it is there again. */
export function puttingBack({ placement }: PlacedThing): (map: MapData) => Command | null {
  return (map) =>
    map.objectPlacements?.some(({ id }) => id === placement.id) ? null : new PlaceObjectCommand({ placement })
}

/**
 * The ids no new thing may get. The hero or a map can still name one that is
 * not in the library, and so does an entry this build cannot read: a new thing
 * with that id would stand where the other one was, with its words.
 */
export function takenThingIds(project: GameProjectData, maps: readonly MapData[]): Set<string> {
  const { entityLibrary = [], playerActorId } = project
  const placed = maps.flatMap(({ objectPlacements = [] }) => objectPlacements.map(({ defId }) => defId))
  const unread = unreadEntriesOf(project)
    .filter(({ list }) => list === 'entityLibrary')
    .map(unreadIdOf)
  const ids = [...entityLibrary.map(({ id }) => id), playerActorId, ...placed, ...unread]
  return new Set(ids.filter((id) => typeof id === 'string'))
}

/** The ids no new map may get: a door to a map that was deleted must not lead to the new one. */
export function takenMapIds(project: GameProjectData, maps: readonly MapData[]): Set<string> {
  const doors = [project.entityLibrary, project.routines, ...maps.map((map) => map.objectPlacements)]
  return new Set([...project.maps.map(({ id }) => id), ...doors.flatMap(targetMaps)])
}

function targetMaps(value: unknown): string[] {
  if (typeof value !== 'object' || value === null) return []
  return Object.entries(value).flatMap(([key, inner]) =>
    key === 'targetMapId' && typeof inner === 'string' ? [inner] : targetMaps(inner),
  )
}
