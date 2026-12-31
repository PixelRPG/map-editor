import type { Actor, EventEmitter, Scene } from 'excalibur'
import { BrokenThingsComponent } from '../components/broken-things.component.ts'
import { CarriableComponent } from '../components/carriable.component.ts'
import { GameSaveStateComponent } from '../components/game-save-state.component.ts'
import { PlacementIdComponent } from '../components/placement-id.component.ts'
import { TileTransformComponent } from '../components/tile-transform.component.ts'
import type { ComponentSpecRegistry } from '../entity/component-spec.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { EntityDefinition } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { buildDroppedThing } from './dropped-thing.ts'
import { placementById } from './map-lookup.ts'
import { isLeftOn, rememberTile } from './moved-things.ts'

/** What breaking a thing needs to know of the game. */
export interface BreakingWorld {
  readonly events: EventEmitter<EngineEventMap>
  readonly mapResource: MapResource
  readonly entityLibrary: readonly EntityDefinition[]
  readonly componentRegistry?: ComponentSpecRegistry
}

/**
 * `thing` goes to pieces where it lies, and what is in it lies there.
 *
 * **What is in it is never lost.** The thing is gone for good only once somebody has taken that
 * (`DroppedThing.from`); until then it is whole again, at home and with everything in it, the next
 * time somebody comes to the map. So nobody gets the same thing out of it twice either. Where somebody
 * has left another thing on its tile at home, it is whole again where it broke.
 */
export function breakApart(scene: Scene, game: BreakingWorld, thing: Actor): void {
  const { events, mapResource, entityLibrary, componentRegistry } = game
  const at = thing.get(TileTransformComponent)
  const placementId = thing.get(PlacementIdComponent)?.id
  const home = placementById(mapResource.mapData, placementId)
  if (!at || !placementId || !home) return
  const { tileX, tileY, layerId } = at
  const before = SessionState.get(scene, BrokenThingsComponent)?.placementIds ?? []
  SessionState.set(scene, new BrokenThingsComponent([...before, placementId]))
  const world = SessionState.get(scene, GameSaveStateComponent)?.world
  const isTaken = isLeftOn(mapResource.mapData, home, placementId, world)
  rememberTile(scene, mapResource, placementId, isTaken ? at : home)
  events.emit(EngineEvent.THING_BROKE, { placementId })
  scene.world.entityManager.removeEntity(thing)
  const itemId = thing.get(CarriableComponent)?.dropItemId
  if (!itemId) return
  const inside = { id: `drop:${placementId}`, itemId, tileX, tileY, layerId, from: placementId }
  scene.add(buildDroppedThing(scene, inside, mapResource, entityLibrary, componentRegistry) as Actor)
}

/** Whether `placementId` went to pieces on this visit. */
export function isBroken(scene: Scene, placementId: string): boolean {
  return SessionState.get(scene, BrokenThingsComponent)?.placementIds.includes(placementId) ?? false
}
