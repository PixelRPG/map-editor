import type { Actor, Entity, Scene } from 'excalibur'
import { CompanionComponent } from '../components/companion.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import { TriggerComponent } from '../components/trigger.component.ts'
import { isLeaving } from './door-taken.ts'
import { whose } from './hero-arrival.ts'
import { standingHeroes, tileStoodOn } from './heroes.ts'

/** Whether `hero` is at most `tiles` away from `thing`, also diagonally. Walls do not count. */
export function isNear(thing: Entity, hero: Actor, tiles: number): boolean {
  const at = thing.get(TileTransformComponent)
  const there = tileStoodOn(hero)
  if (!at || !there) return false
  return Math.max(Math.abs(there.tileX - at.tileX), Math.abs(there.tileY - at.tileY)) <= tiles
}

/**
 * The hero who is near a thing that waits for one, the first player before the
 * others. Nobody is near a friend who comes along, or it would never end, nor
 * is somebody on the way through a door near anything.
 */
export function heroNear(scene: Scene, thing: Entity): Actor | null {
  const trigger = thing.get(TriggerComponent)
  if (trigger?.on !== 'near' || !thing.isActive || thing.has(CompanionComponent)) return null
  const isHere = (hero: Actor) => !isLeaving(scene, whose(hero)) && isNear(thing, hero, trigger.tiles)
  return standingHeroes(scene).find(isHere) ?? null
}
