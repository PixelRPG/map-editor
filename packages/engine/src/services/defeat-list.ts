import { type Component, type ComponentCtor, Entity, type Scene } from 'excalibur'
import { DefeatListComponent } from '../components/defeat-list.component.ts'
import { DialogueComponent } from '../components/dialogue.component.ts'
import { EventActionsComponent } from '../components/event-actions.component.ts'
import { PlacementIdComponent } from '../components/placement-id.component.ts'
import { TeleportComponent } from '../components/teleport.component.ts'

/** What of a body still counts when it has gone: its words, its steps, and where it leads. */
const LEFT_BEHIND: readonly ComponentCtor<Component>[] = [DialogueComponent, EventActionsComponent, TeleportComponent]

/** The bodiless entity the list of `body` runs on. */
export function defeatListOf(body: Entity, once: boolean): Entity {
  const list = new Entity([new DefeatListComponent(body.get(PlacementIdComponent)?.id ?? null, once)], 'defeat-list')
  for (const type of LEFT_BEHIND) {
    const component = body.get(type)
    if (component) list.addComponent(component.clone())
  }
  return list
}

/** Whether a list of somebody defeated has not begun yet. Walks the entities, so ask on a request. */
export function hasDefeatListWaiting(entities: Iterable<Entity>): boolean {
  for (const entity of entities) if (entity.get(DefeatListComponent)?.begun === false) return true
  return false
}

/**
 * Let the list of `placementId` write down that the thing is gone, if it is
 * still waiting. `false` = there is none, and the caller says it now.
 */
export function leaveRemovalToList(scene: Scene, placementId: string): boolean {
  for (const entity of scene.world.entities) {
    const list = entity.get(DefeatListComponent)
    if (!list || list.begun || list.placementId !== placementId) continue
    list.removesThing = true
    return true
  }
  return false
}

/** The placed thing whose list runs on `entity`: itself, or the one that was defeated. */
export function listOwnerId(entity: Entity): string | undefined {
  return entity.get(PlacementIdComponent)?.id ?? entity.get(DefeatListComponent)?.placementId ?? undefined
}
