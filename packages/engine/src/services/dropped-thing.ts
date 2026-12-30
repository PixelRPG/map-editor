import type { Entity, Scene } from 'excalibur'
import { type DroppedThing, DroppedThingComponent } from '../components/dropped-thing.component.ts'
import type { ComponentSpecRegistry } from '../entity/component-spec.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { EntityDefinition, ObjectPlacement } from '../types/data/index.ts'
import { buildInRun } from './presence.ts'

/**
 * A pickup on the ground where an enemy fell. Whoever calls adds it to the scene.
 *
 * Built through the ordinary spawn pipeline from an INLINE definition,
 * so the drop gets the same graphic, tile transform and `item` + walk-
 * onto `trigger` composition an authored pickup would — and
 * `ItemPickupSystem` collects it with no special case. The synthetic
 * placement is never added to the map.
 *
 * **Where its looks come from.** The item is a bare
 * id, so this resolves it against the entity library: an author who
 * makes a `heart` entity with a `visual` gets a heart on the ground,
 * and its `item` / `trigger` components are only filled in when it
 * carries none. Without a match the drop is the bare pair, which in
 * runtime mode renders nothing; a placeholder icon here would hide that
 * the author has made no such thing.
 */
export function buildDroppedThing(
  scene: Scene,
  thing: DroppedThing,
  mapResource: MapResource,
  library: readonly EntityDefinition[],
  registry?: ComponentSpecRegistry,
): Entity {
  const { id, itemId, tileX, tileY, layerId } = thing
  const authored = library.find((candidate) => candidate.id === itemId)
  const components = [...(authored?.components ?? [])]
  if (!components.some((component) => component.type === 'item')) {
    components.push({ type: 'item', itemId, qty: 1 })
  }
  if (!components.some((component) => component.type === 'trigger')) {
    components.push({ type: 'trigger', on: 'walk-onto', once: true })
  }
  const definition: EntityDefinition = { id, name: authored?.name ?? itemId, components }
  const placement: ObjectPlacement = { id, layerId, tileX, tileY, inline: definition }
  const body = buildInRun(scene, placement, definition, mapResource, registry)
  body.addComponent(new DroppedThingComponent(thing))
  return body
}
