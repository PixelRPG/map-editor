import type { Entity } from 'excalibur'
import { HomeTileComponent } from '../components/home-tile.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { LAYER_PLANES } from '../types/data/LayerData.ts'
import { tilePropertiesAt } from './tile-surface.ts'

/** Whether tile `(x, y)` is on the map. */
export function isOnMap(mapResource: MapResource, x: number, y: number): boolean {
  const mapData = mapResource.mapData
  return !!mapData && x >= 0 && y >= 0 && x < mapData.columns && y < mapData.rows
}

/**
 * Whether an actor that walks from tile to tile may enter `(x, y)`: on the map, and nothing solid there on any plane.
 * Only a hero `swims`, and a friend who comes along. For everyone else water that is a wall stays one, also while the run has it open.
 */
export function isTileOpen(mapResource: MapResource, x: number, y: number, swims = false): boolean {
  if (!isOnMap(mapResource, x, y)) return false
  for (const plane of LAYER_PLANES) {
    const tile = mapResource.getTileMapForPlane(plane)?.getTile(x, y)
    if (!tile) continue
    if (tile.isSolid || tile.getColliders().length > 0) return false
    if (!swims && mapResource.needsSwimming(tile)) return false
  }
  return true
}

/**
 * Whether the ground at `(x, y)` is water in a game where the hero swims.
 *
 * Such water need not be a wall, so {@link isTileOpen} lets everybody in. Who
 * chooses their own way keeps out of it all the same ({@link keepsAshore}). A
 * round or a scene that was drawn over it is the author's word, and is walked.
 */
export function isWaterToSwim(mapResource: MapResource, x: number, y: number): boolean {
  return mapResource.isSwimming && tilePropertiesAt(mapResource, x, y).surface === 'water'
}

/** Whether `walker` has to stay out of water: not if it was placed in some, nor if it stands in some now. */
export function keepsAshore(mapResource: MapResource, walker: Entity): boolean {
  if (!mapResource.isSwimming) return false
  const home = walker.get(HomeTileComponent)
  const at = walker.get(TileTransformComponent)
  return ![home, at].some((tile) => tile && isWaterToSwim(mapResource, tile.tileX, tile.tileY))
}
