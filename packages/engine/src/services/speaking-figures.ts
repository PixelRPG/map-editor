import type { Entity } from 'excalibur'
import { DialogueComponent } from '../components/dialogue.component.ts'
import { EventActionsComponent } from '../components/event-actions.component.ts'
import { MovementComponent } from '../components/movement.component.ts'
import { PlacementIdComponent } from '../components/placement-id.component.ts'
import { isPerson } from '../entity/convert.ts'
import { type ActionData, blockBodies } from '../types/data/ActionData.ts'
import type { EntityDefinition } from '../types/data/index.ts'
import { isCalled } from '../types/data/NameText.ts'
import type { LocalizedText } from '../types/data/LocalizedText.ts'

/**
 * Whom a text box with the name `speaker` may stand for: those of `things`
 * who are called so, or who walk and say something under that name themselves. A scene
 * runs on a thing of its own, so the text alone says who speaks in it.
 */
export function figuresCalled(
  speaker: string | null,
  things: Iterable<Entity>,
  library: readonly Pick<EntityDefinition, 'id' | 'name' | 'names'>[],
): Entity[] {
  if (!speaker) return []
  const kinds = new Set(library.filter((def) => isCalled(def, speaker)).map(({ id }) => id))
  return [...things].filter((thing) => {
    const kind = thing.get(PlacementIdComponent)?.entityId
    return (
      (kind && kinds.has(kind)) ||
      speaksAs(thing.get(DialogueComponent)?.speaker, speaker) ||
      (thing.has(MovementComponent) && saysAs(thing.get(EventActionsComponent)?.actions ?? [], speaker))
    )
  })
}

/**
 * Whether `thing` is somebody: whoever can walk, and whoever was made as a
 * person. Only they come over the hero to speak; a chest there looks broken.
 */
export function isSomebody(thing: Entity, library: readonly Pick<EntityDefinition, 'id' | 'editorData'>[]): boolean {
  if (thing.has(MovementComponent)) return true
  const kind = thing.get(PlacementIdComponent)?.entityId
  return library.some((def) => def.id === kind && isPerson(def))
}

/** In whatever language the run is. */
function speaksAs(name: LocalizedText | undefined, speaker: string): boolean {
  if (typeof name !== 'object') return name === speaker
  return Object.values(name).includes(speaker)
}

/** Whether a text of `actions`, or of a list inside them, stands under this name. */
function saysAs(actions: readonly ActionData[], speaker: string): boolean {
  return actions.some(
    (action) =>
      (action.type === 'show-text' && speaksAs(action.speaker, speaker)) ||
      blockBodies(action).some((list) => saysAs(list, speaker)),
  )
}
