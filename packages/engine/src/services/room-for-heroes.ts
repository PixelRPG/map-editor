import type { Actor } from 'excalibur'
import { PlayerActorComponent } from '../components/player-actor.component.ts'
import type { TileCoord } from './actor-tile.ts'
import { type ArrivalWorld, arriveAt } from './hero-arrival.ts'
import { isStandingRoom, placesBeside } from './hero-places.ts'
import { heroesIn, standingOf } from './heroes.ts'
import { looksOn } from './looks-on.ts'

/**
 * Somebody built on `tiles` while the run goes on. Whoever stands where a wall is now,
 * painted or placed, is set on the nearest free tile, on nobody else's. With none within
 * reach they stay, and may walk out of what they stand in (`PlayerActorComponent.isInWall`).
 *
 * Where the leader has somebody is not for a device that looks on to say. There they only
 * may leave what they stand in, so the wall does not push them off the place the leader has them at.
 */
export function makeRoomOn(world: ArrivalWorld, tiles: readonly TileCoord[]): void {
  const { scene, mapResource } = world
  const heroes = heroesIn(scene).filter((hero) => hero.isActive)
  const isWalledIn = (hero: Actor): boolean => {
    const at = standingOf(hero)
    const isBuiltOn = tiles.some((tile) => tile.tileX === at.tileX && tile.tileY === at.tileY)
    return isBuiltOn && !isStandingRoom(scene, mapResource, at)
  }
  for (const hero of heroes.filter(isWalledIn)) {
    if (looksOn(scene)) {
      Object.assign(hero.get(PlayerActorComponent) ?? {}, { isInWall: true, arrivedAt: null })
      continue
    }
    const taken = heroes.filter((other) => other !== hero).map(standingOf)
    const [place] = placesBeside(scene, mapResource, standingOf(hero), 1, taken)
    arriveAt(world, hero, place)
  }
}
