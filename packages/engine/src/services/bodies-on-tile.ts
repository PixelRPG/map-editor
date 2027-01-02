import type { Component, ComponentCtor, Entity, Scene } from 'excalibur'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import type { TileCoord } from './actor-tile.ts'

/** What is on `tile` at this moment, of all that has `part`. */
export function bodiesOnTile(scene: Scene, { tileX, tileY }: TileCoord, part: ComponentCtor<Component>): Entity[] {
  return scene.world.queryManager.createQuery([part, TileTransformComponent]).entities.filter((body) => {
    const at = body.get(TileTransformComponent)
    return body.isActive && at.tileX === tileX && at.tileY === tileY
  })
}
