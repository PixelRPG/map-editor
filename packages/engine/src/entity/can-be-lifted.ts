import type { ActionData } from '../types/data/ActionData.ts'
import type { ComponentData, EntityDefinition } from '../types/data/EntityDefinition.ts'
import type { LocalizedText } from '../types/data/LocalizedText.ts'
import { hasWords } from './can-talk.ts'
import { namesSpeaker, onlyTalks } from './only-talks.ts'
import { effectiveComponents } from './state-overlay.ts'

/** Whatever has one of these has its own word for the button. */
const BUSY: ReadonlySet<string> = new Set(['shop', 'inn', 'item', 'teleport'])

const SOMEBODY: ReadonlySet<string> = new Set(['movement', 'npc-route', 'hostile'])

/**
 * Whether the hero can lift a thing of this definition, by itself or in one of its states: what
 * `isLiftable` and `isReadAndLifted` (`services/action-word.ts`) say of one in a run. The action button does
 * one thing, and lifting comes last; what it only reads out the other button lifts.
 */
export function canBeLifted({ components, states = [] }: Pick<EntityDefinition, 'components' | 'states'>): boolean {
  const isGate = states.some((state) => state.components.some((c) => c.type === 'collision' && c.blocking === false))
  return [null, ...states.map(({ id }) => id)].some((id) => {
    const all = effectiveComponents(components, states, id)
    if (!all.some(({ type }) => type === 'carriable') || !all.some(waitsForButton)) return false
    if (!all.some(isBusy)) return true
    // A gate that is shut opens some day, whatever it says till then.
    return !(isGate && id === null) && !all.some(isSomebody) && all.every(isAtMostRead)
  })
}

const waitsForButton = ({ type, on }: ComponentData): boolean => type === 'trigger' && on === 'action-button'

/** Nobody is lifted. One without a name, who stands still, is known by their clothes. */
function isSomebody({ type, ...data }: ComponentData): boolean {
  return SOMEBODY.has(type) || (type === 'outfit' && Object.values(data).some(Boolean))
}

function isBusy({ type, lines, actions }: ComponentData): boolean {
  if (type === 'dialogue') return Array.isArray(lines) && (lines as LocalizedText[]).some(hasWords)
  if (type === 'actions') return Array.isArray(actions) && (actions as ActionData[]).length > 0
  return BUSY.has(type)
}

/** Whether all that is busy about it is that it says something, with nobody named who says it. */
function isAtMostRead(component: ComponentData): boolean {
  if (!isBusy(component)) return true
  if (component.type === 'dialogue') return !component.speaker
  if (component.type !== 'actions') return false
  const actions = component.actions as ActionData[]
  return onlyTalks(actions) && !actions.some(namesSpeaker)
}
