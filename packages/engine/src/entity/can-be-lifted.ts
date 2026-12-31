import type { ActionData } from '../types/data/ActionData.ts'
import type { ComponentData, EntityDefinition } from '../types/data/EntityDefinition.ts'
import type { LocalizedText } from '../types/data/LocalizedText.ts'
import { hasWords } from './can-talk.ts'
import { effectiveComponents } from './state-overlay.ts'

/** Whatever has one of these has its own word for the button. */
const BUSY: ReadonlySet<string> = new Set(['shop', 'inn', 'item', 'teleport'])

/**
 * Whether the hero can lift a thing of this definition, by itself or in one of its states: what
 * `isLiftable` (`services/action-word.ts`) says of one in a run. The button does one thing, and
 * lifting comes last.
 */
export function canBeLifted({ components, states = [] }: Pick<EntityDefinition, 'components' | 'states'>): boolean {
  return [null, ...states.map(({ id }) => id)]
    .map((id) => effectiveComponents(components, states, id))
    .some((all) => all.some(({ type }) => type === 'carriable') && all.some(waitsForButton) && !all.some(isBusy))
}

const waitsForButton = ({ type, on }: ComponentData): boolean => type === 'trigger' && on === 'action-button'

function isBusy({ type, lines, actions }: ComponentData): boolean {
  if (type === 'dialogue') return Array.isArray(lines) && (lines as LocalizedText[]).some(hasWords)
  if (type === 'actions') return Array.isArray(actions) && (actions as ActionData[]).length > 0
  return BUSY.has(type)
}
