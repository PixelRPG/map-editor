import type { Entity, Scene } from 'excalibur'
import { Actor } from 'excalibur'
import {
  conditionStateFor,
  EMPTY_WORLD,
  GameSaveStateComponent,
  heldViewOf,
} from '../components/game-save-state.component.ts'
import type { ComponentSpecRegistry } from '../entity/component-spec.ts'
import { presenceCondition } from '../entity/presence-condition.ts'
import { buildPlacementEntity } from '../entity/spawn-placement.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { evaluateCondition } from '../types/data/Condition.ts'
import type { EntityDefinition, ObjectPlacement } from '../types/data/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { areObjectsVisible } from './editor-view.ts'

/**
 * Whether a placed thing is in the world of a run. One that is not there has no
 * entity, so it takes no room, says nothing, is not drawn and hits nobody, and
 * no other system needs to know. Whoever builds a placed thing for a run asks
 * here first. The editor never does: it shows what is on the map.
 */

/** `false` for one that is gone for good, and while its "only there when" does not hold. */
export function isThere(
  { id }: Pick<ObjectPlacement, 'id'>,
  { components }: Pick<EntityDefinition, 'components'>,
  store: Pick<GameSaveStateComponent, 'world' | 'players'> | null | undefined,
): boolean {
  const world = store?.world ?? EMPTY_WORLD
  if (world.removedThings.includes(id)) return false
  const when = presenceCondition(components)
  return !when || evaluateCondition(when, conditionStateFor(world, id, heldViewOf(store)))
}

/** A thing that comes into the world while a run is on: without the frame and the signs of the editor. */
export function buildInRun(
  scene: Scene,
  placement: ObjectPlacement,
  definition: EntityDefinition,
  mapResource: MapResource,
  registry?: ComponentSpecRegistry,
): Entity {
  const layersById = new Map((mapResource.mapData?.layers ?? []).map((layer) => [layer.id, layer]))
  const store = SessionState.get(scene, GameSaveStateComponent)
  const entity = buildPlacementEntity(placement, definition, mapResource, layersById, registry, {
    runtime: true,
    world: store?.world,
    held: heldViewOf(store),
  })
  if (entity instanceof Actor && !areObjectsVisible(scene)) entity.graphics.isVisible = false
  return entity
}
