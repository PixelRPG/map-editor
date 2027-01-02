import type { Actor } from 'excalibur'
import { PlayerActorComponent } from '../components/player-actor.component.ts'
import type { TileCoord } from './actor-tile.ts'
import { type ArrivalWorld, arriveAt } from './hero-arrival.ts'
import { freePlaceNear, isStandingRoom, placesBeside } from './hero-places.ts'
import { heroesIn, standingOf } from './heroes.ts'
import { looksOn } from './looks-on.ts'
import { isOnMap } from './tile-entry.ts'

/**
 * Somebody built on `tiles` while the run goes on. Whoever stands where a wall is now,
 * painted or placed, is set on the nearest free tile, on nobody else's. With none within
 * reach they stay, and may walk out of what they stand in (`PlayerActorComponent.isInWall`).
 * Whoever stands where the map was cut off comes back on it, however far that is.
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
    const at = standingOf(hero)
    const taken = heroes.filter((other) => other !== hero).map(standingOf)
    const isOutside = !isOnMap(mapResource, at.tileX, at.tileY)
    const back = isOutside && freePlaceNear(scene, mapResource, { x: at.tileX + 0.5, y: at.tileY + 0.5 })
    const [beside] = placesBeside(scene, mapResource, at, 1, taken)
    arriveAt(world, hero, back ? { ...back, facing: at.facing } : beside)
  }
}
