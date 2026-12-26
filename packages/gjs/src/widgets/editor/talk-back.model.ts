import type { ActionData, ComponentData, EntityDefinition } from '@pixelrpg/engine'

import {
  collectActionIds,
  type IfAction,
  leadingTexts,
  makeActionId,
  type ShowTextAction,
} from './event-action-model.ts'
import type { Words } from './other-words.model.ts'
import { mayAskMore, talkOf, withoutCase } from './talk.model.ts'

/** GTK-free half of the Undo of a talk that was taken out: it goes into what the thing says by then. */

/** What a thing says and does when one talks to it. */
export const isWords = ({ type }: ComponentData): boolean => type === 'dialogue' || type === 'actions'

/** A talk that was taken out of a thing. */
export interface TakenTalk {
  /** The question with what is said and done then, and all that came after it. */
  readonly block: IfAction
  /** The questions the game asks after it, by id; it may still learn of more. */
  readonly after: ReadonlySet<string>
  /** What the thing said then: a talk that is alone becomes plain words, without the ids. */
  readonly was: readonly ComponentData[]
}

/**
 * In which order the talks of each thing were ever seen. Of two that were taken
 * out one after the other the second no longer knows where the first one stood.
 */
export class TalkOrder {
  private readonly _after = new Map<string, Set<string>>()

  see(thing: string, components: readonly ComponentData[]): void {
    const ids = talkOf(actionsOf(components))?.cases.map(({ id }) => id) ?? []
    ids.forEach((id, i) => {
      const after = this.after(thing, id)
      for (const later of ids.slice(i + 1)) after.add(later)
    })
  }

  /** The talks that come after `id`, also those seen from now on. */
  after(thing: string, id: string): Set<string> {
    const key = JSON.stringify([thing, id])
    const known = this._after.get(key) ?? new Set()
    this._after.set(key, known)
    return known
  }
}

/** The case `id` of what `components` say, to put it back later; `null` where there is none. */
export function takenTalk(
  components: readonly ComponentData[],
  id: string,
  after: ReadonlySet<string>,
): TakenTalk | null {
  const actions = actionsOf(components)
  if (!withoutCase(actions, id)) return null
  const block = blockOf(actions, id)
  return block && { block, after, was: components.filter(isWords) }
}

/** Whether the talk is missing in `thing` and has room there. */
export function isTalkMissing(thing: EntityDefinition | null, { block }: TakenTalk): boolean {
  const actions = actionsOf(thing?.components ?? [])
  if (!thing || collectActionIds(actions).has(block.id)) return false
  return talkOf(actions) === null || mayAskMore(actions)
}

/**
 * `thing` with that one talk again. All else stays as it is now: another talk
 * that went or came meanwhile, and each word somebody changed.
 */
export function withTalkBack(thing: EntityDefinition, taken: TakenTalk): EntityDefinition {
  const { components } = thing
  const words = components.find(({ type }) => type === 'dialogue') as (ComponentData & Words) | undefined
  const list = components.find(({ type }) => type === 'actions')
  const said = asTexts(words, taken)
  const actions = putBack([...said, ...actionsOf(components)], taken)
  const held = taken.was.find(({ type }) => type === 'actions')
  // On a map the thing keeps what its library entry has: there its words were only emptied.
  const emptied = taken.was.find(({ type }) => type === 'dialogue')
  const next = [...(emptied ? [emptied] : []), { ...held, ...list, type: 'actions', actions }]
  return { ...thing, components: withWordsOf(components, next) }
}

/** `components` with `words` in the place of what the thing said. */
export function withWordsOf(components: readonly ComponentData[], words: readonly ComponentData[]): ComponentData[] {
  const at = Math.max(0, components.findIndex(isWords))
  const others = components.filter((component) => !isWords(component))
  return [...others.slice(0, at), ...words, ...others.slice(at)]
}

const actionsOf = (components: readonly ComponentData[]): ActionData[] =>
  (components.find(({ type }) => type === 'actions')?.actions ?? []) as ActionData[]

function blockOf(actions: readonly ActionData[], id: string): IfAction | null {
  const [block] = actions
  if (block?.type !== 'if') return null
  return block.id === id ? block : blockOf(block.otherwise ?? [], id)
}

/** Plain words as texts of a list, under the ids they had there. */
function asTexts(words: Words | undefined, { block, was }: TakenTalk): ShowTextAction[] {
  const before = leadingTexts(block.otherwise ?? [])
  const taken = collectActionIds(was)
  return (words?.lines ?? [])
    .filter((line) => line !== '')
    .map((text, i) => ({
      ...before[i],
      id: before[i]?.id ?? makeActionId('show-text', taken),
      type: 'show-text',
      text,
      ...(words?.speaker !== undefined && { speaker: words.speaker }),
    }))
}

function putBack(actions: readonly ActionData[], taken: TakenTalk): ActionData[] {
  const [first, ...rest] = actions
  if (first?.type === 'if' && talkOf(actions) && !taken.after.has(first.id)) {
    // One that nobody has seen beside it is new, and those stand before the others.
    return [{ ...first, otherwise: putBack(first.otherwise ?? [], taken) }, ...rest]
  }
  // What happened after the talk whatever was said stays behind it.
  const inside = new Set((taken.block.otherwise ?? []).map(({ id }) => id))
  const isTalk = first?.type === 'if' ? 1 : leadingTexts(actions).length
  const end = Math.max(isTalk, actions.findLastIndex(({ id }) => inside.has(id)) + 1)
  const otherwise = actions.slice(0, end)
  const quiet: ShowTextAction = {
    id: makeActionId('show-text', collectActionIds([actions, taken.block])),
    type: 'show-text',
    text: '',
  }
  return [{ ...taken.block, otherwise: otherwise.length > 0 ? otherwise : [quiet] }, ...actions.slice(end)]
}
