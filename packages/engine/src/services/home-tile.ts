import type { Actor } from 'excalibur'
import { HomeTileComponent } from '../components/home-tile.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'

/** Note where a placed thing stands before it is moved for the first time in a run. The hero has no tile of its own and is left out. */
export function rememberHome(actor: Actor): void {
  const at = actor.get(TileTransformComponent)
  if (at && !actor.has(HomeTileComponent)) actor.addComponent(new HomeTileComponent(at.tileX, at.tileY))
}
