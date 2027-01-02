import type { MapResource } from '../resource/MapResource.ts'
import { isSpriteRefSolid } from '../resource/sprite-solidity.ts'
import type { TileCoord } from './actor-tile.ts'
import { isOnMap } from './tile-entry.ts'
import { picturesAt } from './tile-surface.ts'

/**
 * Whether something that is thrown there falls into water, be it a wall or not. Water under a
 * bridge is none, nor is it where a rock lies on it that says nothing of what it is.
 */
export function isOpenWater(map: MapResource, { tileX, tileY }: TileCoord): boolean {
  if (!isOnMap(map, tileX, tileY)) return false
  for (const { spriteSetId, spriteId, solid, plane } of picturesAt(map, tileX, tileY)) {
    // One walks and throws below it.
    if (plane === 'overlay') continue
    const def = map.getSpriteSetResource(spriteSetId)?.data?.sprites.find(({ id }) => id === spriteId)
    if (def?.tileProperties) return def.tileProperties.surface === 'water'
    if (isSpriteRefSolid(def, solid)) return false
  }
  return false
}
