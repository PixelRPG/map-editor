import type { Actor, EventEmitter, Scene } from 'excalibur'
import { CarriableComponent } from '../components/carriable.component.ts'
import { PlacementIdComponent } from '../components/placement-id.component.ts'
import type { ComponentSpecRegistry } from '../entity/component-spec.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { EntityDefinition } from '../types/data/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { awayTillNextVisit } from './away-things.ts'
import { buildDroppedThing } from './dropped-thing.ts'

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
  const placementId = thing.get(PlacementIdComponent)?.id
  const at = awayTillNextVisit(scene, mapResource, thing, 'broke')
  if (!at || !placementId) return
  const { tileX, tileY, layerId } = at
  events.emit(EngineEvent.THING_BROKE, { placementId })
  scene.world.entityManager.removeEntity(thing)
  const itemId = thing.get(CarriableComponent)?.dropItemId
  if (!itemId) return
  const inside = { id: `drop:${placementId}`, itemId, tileX, tileY, layerId, from: placementId }
  scene.add(buildDroppedThing(scene, inside, mapResource, entityLibrary, componentRegistry) as Actor)
}
