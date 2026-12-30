import type { Actor, Entity, EventEmitter, Query, Scene, World } from 'excalibur'
import { CompanionComponent } from '../components/companion.component.ts'
import { DoorTakenComponent } from '../components/door-taken.component.ts'
import { PlacementIdComponent } from '../components/placement-id.component.ts'
import { PlayerComponent } from '../components/player-actor.component.ts'
import type { BodyName } from '../types/body-name.ts'
import { EngineEvent, type EngineEventMap } from '../types/engine-events.ts'
import { SessionState } from '../utils/session-state.ts'
import { heroOf } from './heroes.ts'

const queries = new WeakMap<World, Query<typeof PlacementIdComponent>>()

/** The name events call `entity` by; `null` for what is neither a hero nor made from a placement. */
export function bodyName(entity: Entity): BodyName | null {
  const playerId = entity.get(PlayerComponent)?.playerId
  if (playerId !== undefined) return { playerId }
  const placementId = entity.get(PlacementIdComponent)?.id
  if (placementId === undefined) return null
  const homeMapId = entity.get(CompanionComponent)?.home.mapId
  return homeMapId === undefined ? { placementId } : { placementId, homeMapId }
}

/** Whether `name` means `entity`. */
export function isBody(entity: Entity, name: BodyName): boolean {
  if ('playerId' in name) return entity.get(PlayerComponent)?.playerId === name.playerId
  return (
    entity.get(PlacementIdComponent)?.id === name.placementId &&
    entity.get(CompanionComponent)?.home.mapId === name.homeMapId
  )
}

/**
 * The body `name` means in this scene. While a thing is built anew, the one on
 * its way out has the same name: the one that stays is meant.
 */
export function bodyOf(scene: Scene, name: BodyName): Actor | null {
  if ('playerId' in name) return heroOf(scene, name.playerId)
  let leaving: Entity | null = null
  for (const entity of placed(scene.world)) {
    if (!isBody(entity, name)) continue
    if (entity.isActive) return entity as Actor
    leaving = entity
  }
  return leaving as Actor | null
}

/** Say that `body` has claimed its next tile, or `yields` the one it is on. */
export function sayMoved(events: EventEmitter<EngineEventMap>, body: Entity, yields?: boolean): void {
  const who = bodyName(body)
  if (who) events.emit(EngineEvent.NPC_TILE_CHANGED, yields === undefined ? { who } : { who, yields })
}

/** Say that `source` has hit `target`. Once a door was taken nothing hurts any more: nobody loses a game that already goes on elsewhere. */
export function sayHit(
  events: EventEmitter<EngineEventMap>,
  { target, source, amount }: { target: Entity; source: Entity; amount: number },
): void {
  if (target.scene && SessionState.get(target.scene, DoorTakenComponent)) return
  const hit = bodyName(target)
  if (hit) events.emit(EngineEvent.DAMAGE_DEALT, { target: hit, source: bodyName(source) ?? undefined, amount })
}

function placed(world: World): readonly Entity[] {
  let query = queries.get(world)
  if (!query) {
    query = world.queryManager.createQuery([PlacementIdComponent])
    queries.set(world, query)
  }
  return query.entities
}
