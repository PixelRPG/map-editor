import type { MapResource } from '../resource/MapResource.ts'
import { LAYER_PLANES } from '../types/data/LayerData.ts'

/** Whether tile `(x, y)` is on the map. */
export function isOnMap(mapResource: MapResource, x: number, y: number): boolean {
  const mapData = mapResource.mapData
  return !!mapData && x >= 0 && y >= 0 && x < mapData.columns && y < mapData.rows
}

/** Whether an actor that walks from tile to tile may enter `(x, y)`: on the map, and nothing solid there on any plane. */
export function isTileOpen(mapResource: MapResource, x: number, y: number): boolean {
  if (!isOnMap(mapResource, x, y)) return false
  for (const plane of LAYER_PLANES) {
    const tile = mapResource.getTileMapForPlane(plane)?.getTile(x, y)
    if (tile && (tile.isSolid || tile.getColliders().length > 0)) return false
  }
  return true
}
