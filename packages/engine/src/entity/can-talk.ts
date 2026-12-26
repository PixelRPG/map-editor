import { type ActionData, blockBodies } from '../types/data/ActionData.ts'
import type { ComponentData, EntityDefinition } from '../types/data/EntityDefinition.ts'
import type { LocalizedText } from '../types/data/LocalizedText.ts'
import type { RoutineDefinition } from '../types/data/routines.ts'
import { chasesHero } from './round.ts'
import { effectiveComponents } from './state-overlay.ts'

/**
 * Whether the player can talk to a thing of this definition, by itself or in
 * one of its states: it says or asks something, sells something or has rooms.
 * What runs only on its defeat is no talk, see `EventActionSystem`, and an
 * enemy that comes running does not stop for one (`services/trigger-at.ts`).
 */
export function definitionCanTalk(
  { components, states = [] }: Pick<EntityDefinition, 'components' | 'states'>,
  routines: readonly RoutineDefinition[] = [],
): boolean {
  if (chasesHero(components)) return false
  const called = new Set<string>()
  const says = (list: readonly ActionData[]): boolean =>
    list.some((action) => {
      if (action.type === 'show-text') return hasWords(action.text)
      if (action.type === 'ask' || action.type === 'open-bag') return true
      if (action.type !== 'call-routine') return blockBodies(action).some(says)
      if (called.has(action.routineId)) return false
      called.add(action.routineId)
      return says(routines.find(({ id }) => id === action.routineId)?.actions ?? [])
    })
  const talks = ({ type, lines, actions }: ComponentData): boolean => {
    if (type === 'shop' || type === 'inn') return true
    if (type === 'dialogue') return Array.isArray(lines) && lines.some(hasWords)
    return type === 'actions' && Array.isArray(actions) && says(actions as ActionData[])
  }
  return [null, ...states.map(({ id }) => id)]
    .map((id) => effectiveComponents(components, states, id))
    .some((all) => !all.some(({ type, on }) => type === 'trigger' && on === 'defeated') && all.some(talks))
}

/** Whether `text` says anything, in any language. */
export function hasWords(text: LocalizedText): boolean {
  return (typeof text === 'string' ? [text] : Object.values(text)).some((words) => words.trim() !== '')
}
