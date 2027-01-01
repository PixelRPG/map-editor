import type { Actor, Entity } from 'excalibur'

import { CarriesComponent } from '../components/carries.component.ts'
import { EventActionsComponent } from '../components/event-actions.component.ts'
import { PlayerActorComponent } from '../components/player-actor.component.ts'
import type { TapWalkComponent } from '../components/tap-walk.component.ts'
import { TeleportComponent } from '../components/teleport.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { actionTargets } from './action-target.ts'
import { actorFoot, type TileCoord } from './actor-tile.ts'
import { type CounterPlace, counterGroundOf, placesOverCounter } from './counter.ts'
import type { FootBox } from './round-corner.ts'
import { triggerAt } from './trigger-at.ts'
import { findWay } from './walk-way.ts'
import { cornersToTalk } from './way-to-talk.ts'

/** Where one is taken elsewhere by a step, of all `things` that do something, as `x,y`. */
export function doorTiles(things: Iterable<Entity>): Set<string> {
  const doors = new Set<string>()
  for (const thing of things) {
    const at = thing.get(TileTransformComponent)
    if (!at || !triggerAt(thing, at.tileX, at.tileY, 'walk-onto')) continue
    const leads =
      thing.get(TeleportComponent)?.targetMapId ||
      thing.get(EventActionsComponent)?.actions.some(({ type }) => type === 'teleport')
    if (leads) doors.add(`${at.tileX},${at.tileY}`)
  }
  return doors
}

/** From where the button reaches `thing` over a counter, and not something else that is nearer. */
export function placesToTalkOver(
  map: MapResource,
  thing: Entity,
  things: readonly Entity[],
  carries: boolean,
): CounterPlace[] {
  const at = thing.get(TileTransformComponent)
  if (!at || carries) return []
  return placesOverCounter(at, counterGroundOf(map)).filter((place) =>
    actionTargets(things, place, map).includes(thing),
  )
}

/**
 * Look for the way of `walk` from where the hero is now, and write it into it: around the doors
 * among `things`, and to somebody so that both can be seen, or before their counter where that is
 * nearer. Gives the last tile of it.
 */
export function planTapWay(
  map: MapResource,
  hero: Actor,
  walk: TapWalkComponent,
  things: readonly Entity[],
): TileCoord {
  const feet = feetBox(hero)
  const doors = doorTiles(things)
  const { target } = walk
  const way = findWay({
    map,
    feet,
    goal: walk.goal,
    beside: target !== null,
    asWell: target?.deed === 'use' ? placesToTalkOver(map, target.thing, things, hero.has(CarriesComponent)) : [],
    isInWall: hero.get(PlayerActorComponent)?.isInWall ?? false,
    isAvoided: (tileX, tileY) => doors.has(`${tileX},${tileY}`),
  })
  walk.arrives = way.arrives
  // As near as they are already is no way.
  const { tileWidth, tileHeight } = map.mapData
  const goesOn = Math.floor(feet.x / tileWidth) !== way.end.tileX || Math.floor(feet.y / tileHeight) !== way.end.tileY
  const corners = target?.deed === 'use' ? cornersToTalk(map, feet, way, walk.goal) : way.corners
  walk.corners = way.arrives || goesOn ? [...corners] : []
  walk.plannedMs = 0
  walk.heldUpMs = 0
  return way.end
}

function feetBox(hero: Actor): FootBox {
  const { x, y } = actorFoot(hero)
  const { width, height } = hero.collider.bounds
  return { x, y, halfX: width / 2, halfY: height / 2 }
}
