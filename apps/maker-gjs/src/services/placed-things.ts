import {
  type Command,
  type GameProjectData,
  heroIds,
  isInBounds,
  type MapData,
  type ObjectPlacement,
  PlaceObjectCommand,
  RemoveObjectCommand,
  unreadEntriesOf,
  unreadMapEntriesOf,
  unreadIdOf,
} from '@pixelrpg/engine'

import { idsAskedFor } from './people-asked-for.ts'

/** A thing of the library as it stands on a map. */
export interface PlacedThing {
  readonly mapId: string
  readonly placement: ObjectPlacement
  /** It lay beyond the edge of its map already: that is no reason not to put it back. */
  readonly wasBeyond?: boolean
}

/** Every place on `maps` where the thing `entityId` stands, or one of several. */
export function placesOf(entityId: string | readonly string[], maps: readonly MapData[]): PlacedThing[] {
  const ids = new Set(typeof entityId === 'string' ? [entityId] : entityId)
  return maps.flatMap(({ id, objectPlacements = [] }) =>
    objectPlacements
      .filter(({ defId }) => defId !== undefined && ids.has(defId))
      .map((placement) => ({ mapId: id, placement })),
  )
}

/** Takes one off its map, as it is by then; `null` when it is gone already. */
export function takingOff({ placement: { id } }: PlacedThing): (map: MapData) => Command | null {
  return (map) => {
    const placement = map.objectPlacements?.find((one) => one.id === id)
    return placement ? new RemoveObjectCommand({ placement }) : null
  }
}

/** Puts one back where it was; `null` when it is there again, or its place was cut off the map meanwhile. */
export function puttingBack({ placement, wasBeyond = false }: PlacedThing): (map: MapData) => Command | null {
  return (map) => {
    const isBack = map.objectPlacements?.some(({ id }) => id === placement.id)
    const hasRoom = wasBeyond || isInBounds(map, placement.tileX, placement.tileY)
    return isBack || !hasRoom ? null : new PlaceObjectCommand({ placement })
  }
}

/**
 * The ids no new thing may get. A hero, a map or a condition can still name
 * one that is not in the library, and so does an entry this build cannot read:
 * a new thing with that id would stand where the other one was, with its words.
 */
export function takenThingIds(project: GameProjectData, maps: readonly MapData[]): Set<string> {
  const { entityLibrary = [] } = project
  const placed = maps.flatMap(({ objectPlacements = [] }) => objectPlacements.map(({ defId }) => defId))
  const unreadPlaced = maps.flatMap(unreadMapEntriesOf).map(({ entry }) => (entry as { defId?: string } | null)?.defId)
  const unread = unreadEntriesOf(project)
    .filter(({ list }) => list === 'entityLibrary')
    .map(unreadIdOf)
  const asked = idsAskedFor(project, maps)
  const ids = [
    ...entityLibrary.map(({ id }) => id),
    ...heroIds(project),
    ...placed,
    ...unreadPlaced,
    ...unread,
    ...asked,
  ]
  return new Set(ids.filter((id) => typeof id === 'string'))
}
