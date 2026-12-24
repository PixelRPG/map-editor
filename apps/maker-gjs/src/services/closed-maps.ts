import type { GameProjectResource } from '@pixelrpg/engine'

import type { ClosedMaps } from './collab-map-ops.ts'

/** The maps of an open project, as the shared session needs them for edits to a map that is not on screen. */
export function closedMapsOf(resource: GameProjectResource, changed: (mapId: string) => void): ClosedMaps {
  return {
    find: (mapId) => {
      if (!resource.data.maps.some(({ id }) => id === mapId)) return null
      // Not loaded yet: a peer made it a moment ago.
      return resource.maps.get(mapId) ?? resource.loadMap(mapId)
    },
    changed,
  }
}
