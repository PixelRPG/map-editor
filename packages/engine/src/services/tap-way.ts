import type { Actor, Entity, Scene } from 'excalibur'

import { CarriesComponent } from '../components/carries.component.ts'
import { EventActionsComponent } from '../components/event-actions.component.ts'
import { PlayerActorComponent } from '../components/player-actor.component.ts'
import type { TapWalkComponent } from '../components/tap-walk.component.ts'
import { TeleportComponent } from '../components/teleport.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { actionTargets } from './action-target.ts'
import { actorFoot, type TileCoord } from './actor-tile.ts'
import { carriedBy } from './carrying.ts'
import { type CounterPlace, counterGroundOf, placesOverCounter } from './counter.ts'
import type { FootBox } from './round-corner.ts'
import { groundFor } from './set-down.ts'
import { facingWaterBeside, facingWaterToward, stancesToThrowInto } from './throw-stance.ts'
import { isWaterToSwim } from './tile-entry.ts'
import { triggerAt } from './trigger-at.ts'
import { findWay, type Way, type WayRequest } from './walk-way.ts'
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
 * nearer. With something to throw into the goal, it ends where a throw gets there. Gives the last tile of it.
 */
export function planTapWay(
  map: MapResource,
  hero: Actor,
  walk: TapWalkComponent,
  things: readonly Entity[],
): TileCoord {
  const doors = doorTiles(things)
  const isDoor = (tileX: number, tileY: number) => doors.has(`${tileX},${tileY}`)
  const thing = walk.throws ? carriedBy(hero) : null
  if (thing && hero.scene) return planThrow(hero.scene, map, { hero, walk, thing, isDoor })
  const { target } = walk
  const request = {
    ...wayOf(map, hero),
    goal: walk.goal,
    beside: target !== null,
    asWell: target?.deed === 'use' ? placesToTalkOver(map, target.thing, things, hero.has(CarriesComponent)) : [],
    isAvoided: isDoor,
  }
  const way = findWay(request)
  takeWay(
    walk,
    request,
    target?.deed === 'use' ? { ...way, corners: cornersToTalk(map, request.feet, way, walk.goal) } : way,
  )
  return way.end
}

interface ThrowWay {
  readonly hero: Actor
  readonly walk: TapWalkComponent
  readonly thing: Entity
  readonly isDoor: (tileX: number, tileY: number) => boolean
}

/** They stay where a throw already falls in beside the goal, and never swim: it would be put down before. */
function planThrow(scene: Scene, map: MapResource, { hero, walk, thing, isDoor }: ThrowWay): TileCoord {
  const { goal } = walk
  const from = wayOf(map, hero)
  const here = tileOfFeet(from)
  const ground = groundFor(scene, map, thing)
  const stances = stancesToThrowInto(ground, goal)
  const facingAt = (at: TileCoord) => stances.find((one) => isSame(one, at))?.facing
  const facing = facingAt(here) ?? facingWaterBeside(ground, here, goal)
  const way: Way = facing
    ? { corners: [], end: here, arrives: true }
    : findWay({
        ...from,
        goal,
        asWell: stances,
        isAvoided: (tileX, tileY) => isDoor(tileX, tileY) || isWaterToSwim(map, tileX, tileY),
      })
  walk.throwFacing = facing ?? facingAt(way.end) ?? facingWaterToward(ground, way.end, goal)
  takeWay(walk, from, way)
  return way.end
}

const wayOf = (map: MapResource, hero: Actor) => ({
  map,
  feet: feetBox(hero),
  isInWall: hero.get(PlayerActorComponent)?.isInWall ?? false,
})

function takeWay(walk: TapWalkComponent, from: Pick<WayRequest, 'map' | 'feet'>, { arrives, corners, end }: Way): void {
  walk.arrives = arrives
  // As near as they are already is no way.
  walk.corners = arrives || !isSame(tileOfFeet(from), end) ? [...corners] : []
  walk.plannedMs = 0
  walk.heldUpMs = 0
}

function tileOfFeet({ map, feet }: Pick<WayRequest, 'map' | 'feet'>): TileCoord {
  const { tileWidth, tileHeight } = map.mapData
  return { tileX: Math.floor(feet.x / tileWidth), tileY: Math.floor(feet.y / tileHeight) }
}

const isSame = (a: TileCoord, b: TileCoord): boolean => a.tileX === b.tileX && a.tileY === b.tileY

function feetBox(hero: Actor): FootBox {
  const { x, y } = actorFoot(hero)
  const { width, height } = hero.collider.bounds
  return { x, y, halfX: width / 2, halfY: height / 2 }
}
