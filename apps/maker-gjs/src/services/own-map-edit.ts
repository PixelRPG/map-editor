import { type Engine, type ObjectPlacement, PlaceObjectCommand } from '@pixelrpg/engine'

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

/**
 * Change one thing on a map, whether that map is open or not. On the map on
 * screen it is a step like any other. On a closed one it goes into the data
 * the way a friend's edit does, and to the friend. `change` gets the thing as
 * it is right now, never as a page once read it. `ports` is read again after
 * a wait: an engine may have come or gone.
 */
export function changePlacement(
  ports: () => MapEditPorts | null,
  mapId: string,
  placementId: string,
  change: PlacementChange,
): boolean {
  const now = ports()
  const map = now?.maps.find(mapId)
  if (!now || !map || map instanceof Promise) return false
  const settling = now.engine?.whenSettled()
  if (settling) {
    // A scene that is being built may or may not see an edit made now.
    const again = () => void changePlacement(ports, mapId, placementId, change)
    settling.then(again, again)
    return true
  }
  const thing = map.mapData?.objectPlacements?.find(({ id }) => id === placementId)
  const placement = thing ? change(thing) : null
  if (!placement) return false
  const command = new PlaceObjectCommand({ placement })
  if (now.engine?.currentMapId === mapId) {
    now.engine.executeCommand(command)
    return true
  }
  editClosedMap(map, mapId, [{ command, direction: 'apply' }], now)
  now.session?.sendMapEdit(mapId, command)
  return true
}
