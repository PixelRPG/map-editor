import type { GameProjectResource } from '@pixelrpg/engine'
import { fingerprintMapData } from '@pixelrpg/gjs'

/** What the Start page's picture of `mapId` depends on: a new key means the picture is out of date. `null` = nothing to draw. */
export function coverKey(
  resource: Pick<GameProjectResource, 'path' | 'maps' | 'missingPictures'>,
  mapId: string,
): string | null {
  const mapData = resource.maps.get(mapId)?.mapData
  if (!mapData) return null
  // A picture that came back changes the cover of the same map.
  return [resource.path, mapId, resource.missingPictures().length, fingerprintMapData(mapData)].join('#')
}
