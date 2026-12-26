import type { ActionData } from '../types/data/ActionData.ts'
import type { ComponentData, EntityDefinition } from '../types/data/EntityDefinition.ts'
import { definitionCanTalk, hasWords } from './can-talk.ts'
import { effectiveComponents } from './state-overlay.ts'

/** What answers a press without a word, or is there to be fought. */
const ANSWERS = new Set(['shop', 'inn', 'item', 'teleport', 'hostile'])

/**
 * Whether a thing of this definition is made to say something and has no words
 * yet: a press on it does nothing at all, in none of its states. One without a
 * place for words is silent on purpose, and one with actions does something.
 */
export function needsWords({ components, states = [] }: Pick<EntityDefinition, 'components' | 'states'>): boolean {
  if (definitionCanTalk({ components, states })) return false
  const answers = ({ type, actions }: ComponentData): boolean =>
    ANSWERS.has(type) || (type === 'actions' && Array.isArray(actions) && actions.length > 0)
  const all = [null, ...states.map(({ id }) => id)].map((id) => effectiveComponents(components, states, id))
  return (
    !all.some((some) => some.some(answers)) &&
    components.some(({ type }) => type === 'dialogue') &&
    components.some(({ type, on }) => type === 'trigger' && on === 'action-button')
  )
}

/**
 * Whether `step` of `list` is a line nobody has written yet: the first one,
 * where the whole list has no words. An empty line beside others is only
 * passed over, as in a talk without conditions.
 */
export function saysNothing(step: ActionData, list: readonly ActionData[]): boolean {
  if (step.type !== 'show-text') return false
  const lines = list.filter((other) => other.type === 'show-text')
  return lines[0] === step && !lines.some(({ text }) => hasWords(text))
}
