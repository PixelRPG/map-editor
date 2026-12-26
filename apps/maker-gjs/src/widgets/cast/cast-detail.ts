import type { CharacterDefinition, EntityDefinition } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'

import { choicesFor } from '../../services/behaviour-choice.ts'

type Known = Pick<EntityDefinition, 'components' | 'editorData'> | null | undefined

/** What a figure is, in one word: the hero is the one that is played, whatever else is offered as one. */
export function characterRole({ isPlayer }: Pick<CharacterDefinition, 'isPlayer'>, entity?: Known): string {
  if (isPlayer) return _('Hero')
  return entity?.components.some(({ type }) => type === 'hostile') ? _('Enemy') : _('Person')
}

/** One line saying what a figure is and does on a map. */
export function characterSubtitle(character: Pick<CharacterDefinition, 'isPlayer'>, entity?: Known): string {
  if (character.isPlayer) return _('Hero · begins at the start of the map')
  const offered = entity && choicesFor({ id: entity.editorData?.template ?? '', components: entity.components })
  const does = offered?.choices.find(({ value }) => value === offered.picked)
  if (!does) return _('Person · stands where you put them')
  return `${characterRole(character, entity)} · ${_(does.title)}`
}
