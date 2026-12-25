import type { CharacterDefinition, EntityDefinition } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'

import { choicesFor } from '../../services/behaviour-choice.ts'

type Known = Pick<EntityDefinition, 'components' | 'editorData'> | null | undefined

/** What a figure is, in one word. */
export function characterRole({ kind }: Pick<CharacterDefinition, 'kind'>, entity?: Known): string {
  if (kind === 'hero') return _('Hero')
  return entity?.components.some(({ type }) => type === 'hostile') ? _('Enemy') : _('Person')
}

/** One line saying what a figure is and does on a map. */
export function characterSubtitle(character: Pick<CharacterDefinition, 'kind'>, entity?: Known): string {
  if (character.kind === 'hero') return _('Hero · begins at the start of the map')
  const offered = entity && choicesFor({ id: entity.editorData?.template ?? '', components: entity.components })
  const does = offered?.choices.find(({ value }) => value === offered.picked)
  if (!does) return _('Person · stands where you put them')
  return `${characterRole(character, entity)} · ${_(does.title)}`
}
