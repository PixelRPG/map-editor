import { type Actor, type Entity, MotionComponent } from 'excalibur'
import { PlayerActorComponent } from '../components/player-actor.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import { actorFoot, type FootPoint, type TileCoord } from './actor-tile.ts'
import type { TileSize } from './foot-step.ts'

/** Half the box the hero stands on, in px. */
export const HERO_HALF_X_PX = 6
export const HERO_HALF_Y_PX = 4

/** What a wall may press into the box before it counts, in px. */
const TOUCH_PX = 0.1

const foot: FootPoint = { x: 0, y: 0 }

/** Whether `hero` would stand in a wall, with one foot at least, if tile `at` were one. One who only touches it does not. */
export function isHeroInTile(hero: Actor, at: Readonly<TileCoord>, { width, height }: Readonly<TileSize>): boolean {
  const { x, y } = actorFoot(hero, foot)
  return (
    Math.abs(x - (at.tileX + 0.5) * width) < width / 2 + HERO_HALF_X_PX - TOUCH_PX &&
    Math.abs(y - (at.tileY + 0.5) * height) < height / 2 + HERO_HALF_Y_PX - TOUCH_PX
  )
}

/** Whether `body` is a hero, a friend, an enemy or anybody else who walks, and is on tile `at`. */
export function isSomebodyInTile(body: Entity, at: Readonly<TileCoord>, size: Readonly<TileSize>): boolean {
  if (body.has(PlayerActorComponent)) return isHeroInTile(body as Actor, at, size)
  // Things have no motion (`takeOffUnused`), and a lamp in a gate must not keep it open.
  if (!body.has(MotionComponent)) return false
  const own = body.get(TileTransformComponent)
  return own?.tileX === at.tileX && own.tileY === at.tileY
}
