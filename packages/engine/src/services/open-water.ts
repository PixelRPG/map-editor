import type { Entity, Scene } from 'excalibur'
import { SpriteRefComponent } from '../components/sprite-ref.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { isSpriteRefSolid } from '../resource/sprite-solidity.ts'
import type { SpriteDataSet } from '../types/data/index.ts'
import type { TileCoord } from './actor-tile.ts'
import { isOnMap } from './tile-entry.ts'
import { picturesAt } from './tile-surface.ts'

/** Water something falls into. `walled`: nobody ever gets in there, as in a well. */
export type OpenWater = 'open' | 'walled'

/**
 * The water something falls into that is thrown there, be it a wall or not; `null` = none. Water under a
 * bridge is none, nor is it where a rock lies on it that says nothing of what it is. A thing whose
 * picture is water is a hole in all that is painted below it. `placed` is what is on the tile, for
 * whoever knows it already.
 */
export function openWaterAt(
  scene: Scene,
  map: MapResource,
  tile: TileCoord,
  placed?: readonly Entity[],
): OpenWater | null {
  const { tileX, tileY } = tile
  if (!isOnMap(map, tileX, tileY)) return null
  if ((placed ?? picturedOn(scene, tile)).some((thing) => isWaterThing(map, thing))) return 'walled'
  for (const { spriteSetId, spriteId, solid, plane } of picturesAt(map, tileX, tileY)) {
    // One walks and throws below it.
    if (plane === 'overlay') continue
    const def = spriteOf(map, spriteSetId, spriteId)
    const isWall = isSpriteRefSolid(def, solid)
    if (def?.tileProperties) {
      const { surface, swimmable } = def.tileProperties
      if (surface !== 'water') return null
      return isWall && !swimmable ? 'walled' : 'open'
    }
    if (isWall) return null
  }
  return null
}

export const isOpenWater = (...asked: Parameters<typeof openWaterAt>): boolean => openWaterAt(...asked) !== null

/** Whether what one sees of `thing` is a tile of water, like the gap in a bridge. */
export function isWaterThing(map: MapResource, thing: Entity): boolean {
  const look = thing.get(SpriteRefComponent)
  return look !== undefined && spriteOf(map, look.spriteSetId, look.spriteId)?.tileProperties?.surface === 'water'
}

/** What was placed on `tile` and has a picture. */
export function picturedOn(scene: Scene, { tileX, tileY }: TileCoord): readonly Entity[] {
  return scene.world.queryManager.createQuery([SpriteRefComponent, TileTransformComponent]).entities.filter((thing) => {
    const at = thing.get(TileTransformComponent)
    return thing.isActive && at.tileX === tileX && at.tileY === tileY
  })
}

function spriteOf(map: MapResource, spriteSetId: string, spriteId: number): SpriteDataSet | undefined {
  return map.getSpriteSetResource(spriteSetId)?.data?.sprites.find(({ id }) => id === spriteId)
}
