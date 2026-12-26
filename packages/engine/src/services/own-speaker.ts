import type { Entity } from 'excalibur'
import { DialogueComponent } from '../components/dialogue.component.ts'
import { PlacementIdComponent } from '../components/placement-id.component.ts'
import { isPerson } from '../entity/convert.ts'
import { resolvePlacementDefinition } from '../entity/data-access.ts'
import type { EntityDefinition, ObjectPlacement } from '../types/data/index.ts'
import type { LocalizedText, TextLanguages } from '../types/data/LocalizedText.ts'
import { nameText } from '../types/data/NameText.ts'

/**
 * Who says the words of `entity` where they name nobody: the speaker of its own
 * dialogue, else a person says them under their own name. A sign or a thing has
 * none. An empty text is a name that was left out on purpose, and stays out.
 * Somebody renamed on a map is called there as the map says.
 */
export function ownSpeaker(
  entity: Entity,
  library: readonly EntityDefinition[],
  placements: readonly ObjectPlacement[],
  languages: TextLanguages,
): LocalizedText | undefined {
  const written = entity.get(DialogueComponent)?.speaker
  if (written !== undefined) return written
  const at = entity.get(PlacementIdComponent)
  const placement = placements.find(({ id }) => id === at?.id)
  const who = placement ? resolvePlacementDefinition(placement, library) : library.find(({ id }) => id === at?.entityId)
  return who && isPerson(who) ? nameText(who, languages) : undefined
}
