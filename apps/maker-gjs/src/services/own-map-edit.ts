import { type Command, type Engine, type MapData, type ObjectPlacement, PlaceObjectCommand } from '@pixelrpg/engine'

import { type ClosedMaps, editClosedMap } from './collab-map-ops.ts'
import type { ProjectSyncSession } from './project-store-broadcast.ts'

/** Where an edit of one's own can go. */
export interface MapEditPorts {
  readonly maps: ClosedMaps
  /** The engine there is now, whichever map it shows. */
  readonly engine: Pick<Engine, 'currentMapId' | 'releaseMap' | 'executeCommand' | 'whenSettled'> | null
  readonly session: Pick<ProjectSyncSession, 'sendMapEdit'> | null
}

/** Answers the thing as it should be, or `null` to leave it. */
export type PlacementChange = (placement: ObjectPlacement) => ObjectPlacement | null

/** Change one thing on a map, see {@link editMap}. `change` gets the thing as it is right now, never as a page once read it. */
export function changePlacement(
  ports: () => MapEditPorts | null,
  mapId: string,
  placementId: string,
  change: PlacementChange,
): boolean {
  return editMap(ports, mapId, (map) => {
    const thing = map.objectPlacements?.find(({ id }) => id === placementId)
    const placement = thing ? change(thing) : null
    return placement ? new PlaceObjectCommand({ placement }) : null
  })
}

/**
 * Edit a map from outside the map editor, whether it is open or not. On the
 * map on screen it is a step like any other. On a closed one it goes into the
 * data the way a friend's edit does, and to the friend. `make` gets the map as
 * it is right now and answers `null` to leave it. `ports` is read again after
 * a wait: an engine may have come or gone.
 */
export function editMap(
  ports: () => MapEditPorts | null,
  mapId: string,
  make: (map: MapData) => Command | null,
): boolean {
  const now = ports()
  const map = now?.maps.find(mapId)
  if (!now || !map || map instanceof Promise) return false
  const settling = now.engine?.whenSettled()
  if (settling) {
    // A scene that is being built may or may not see an edit made now.
    const again = () => void editMap(ports, mapId, make)
    settling.then(again, again)
    return true
  }
  const command = map.mapData ? make(map.mapData) : null
  if (!command) return false
  if (now.engine?.currentMapId === mapId) {
    now.engine.executeCommand(command)
    return true
  }
  editClosedMap(map, mapId, { command, direction: 'apply' }, now)
  now.session?.sendMapEdit(mapId, command)
  return true
}
