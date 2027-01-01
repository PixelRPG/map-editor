import type { Actor, Scene } from 'excalibur'
import { ArmedComponent } from '../components/armed.component.ts'
import { CarriesComponent } from '../components/carries.component.ts'
import { CompanionComponent } from '../components/companion.component.ts'
import { MoveRouteComponent } from '../components/move-route.component.ts'
import { ThrowTargetComponent } from '../components/throw-target.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import { TriggerComponent } from '../components/trigger.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { isReadAndLifted } from './action-word.ts'
import { actionTargets } from './action-target.ts'
import { actorFoot } from './actor-tile.ts'
import { sitsOut, standingOf } from './heroes.ts'
import { adjacentTile, triggerAt } from './trigger-at.ts'

/** An enemy this near, in tiles, and the button is for a blow. */
const BLOW_TILES = 4

/**
 * What the attack button lifts for `hero` now, `null` for nothing. Every device asks this, so whoever
 * presses sees the same as the one who leads.
 *
 * **A blow is never lost for it.** Whoever has something to strike with strikes while an enemy is near.
 */
export function liftedByOther(scene: Scene, map: MapResource, hero: Actor): Actor | null {
  const thing = readAhead(scene, map, hero)
  return thing && !isForABlow(scene, map, hero) ? thing : null
}

/** The thing right in front of `hero` that the action button reads out, and that can be lifted ({@link isReadAndLifted}). */
export function readAhead(scene: Scene, map: MapResource | undefined, hero: Actor): Actor | null {
  if (hero.has(CarriesComponent) || hero.has(MoveRouteComponent) || sitsOut(hero)) return null
  const { tileX, tileY, facing = 'down' } = standingOf(hero)
  const { entities } = scene.world.queryManager.createQuery([TriggerComponent, TileTransformComponent])
  const ahead = adjacentTile(tileX, tileY, facing)
  const thing = actionTargets(entities, { tileX, tileY, facing }, map).find(
    (one) => isReadAndLifted(one) && triggerAt(one, ahead.tileX, ahead.tileY, 'action-button'),
  )
  return (thing as Actor | undefined) ?? null
}

/** Whether the attack button is for a blow: `hero` has something to strike with, and an enemy is near. */
export function isForABlow(scene: Scene, { mapData }: MapResource, hero: Actor): boolean {
  if (!hero.has(ArmedComponent)) return false
  const near = BLOW_TILES * mapData.tileWidth
  const from = actorFoot(hero)
  return scene.world.queryManager.createQuery([ThrowTargetComponent]).entities.some((enemy) => {
    if (!enemy.isActive || enemy.has(CompanionComponent)) return false
    const at = actorFoot(enemy as Actor)
    return Math.hypot(at.x - from.x, at.y - from.y) <= near
  })
}
