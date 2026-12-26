import type { ActionData, Condition, LocalizedText } from '@pixelrpg/engine'

import type { ActionPath, ActionPlace } from './action-list-path.model.ts'
import { fitsInto } from './branch-moves.model.ts'
import {
  type AskAction,
  collectActionIds,
  type IfAction,
  leadingTexts,
  makeActionId,
  type ShowTextAction,
} from './event-action-model.ts'
import { askingFor } from './hand-over.model.ts'
import type { ItemChoice } from './item-picker.model.ts'
import { askIn } from './question-outline.model.ts'

/** GTK-free half of {@link TalkGroup}: the words of a thing that says something else when something is true. */

/** What is asked after some words, and where that question stands in the list. */
export interface TalkQuestion {
  readonly ask: AskAction
  readonly place: ActionPlace
}

/** Other words, and when they are said. */
export interface TalkCase {
  /** The id of the `if` that asks. */
  readonly id: string
  readonly condition: Condition
  readonly texts: readonly ShowTextAction[]
  readonly asks: TalkQuestion | null
}

/** What a thing says, read out of its actions. */
export interface Talk {
  /** What it says while nothing else is true: the first words one hears from it. */
  readonly first: readonly ShowTextAction[]
  readonly firstAsks: TalkQuestion | null
  /** In the order in which the game asks. */
  readonly cases: readonly TalkCase[]
}

/** The words a branch begins with, behind the step that takes what was asked for. */
function wordsOf(branch: readonly ActionData[]): readonly ShowTextAction[] {
  const words = leadingTexts(branch[0]?.type === 'take-item' ? branch.slice(1) : branch)
  // Said once and never again is more than this view can say.
  return words.some(({ once }) => once) ? [] : words
}

function questionIn(branch: readonly ActionData[], path: ActionPath): TalkQuestion | null {
  const ask = askIn(branch)
  return ask ? { ask, place: { path, action: ask.id } } : null
}

/**
 * The talk in `actions`, or `null` for a list of another shape. It has to begin
 * with an "If" that says something, and whose "Otherwise" says something or
 * asks on in the same way: what "Say something else when…" builds. `path` leads
 * to `actions`.
 */
export function talkOf(actions: readonly ActionData[], path: ActionPath = []): Talk | null {
  const [block] = actions
  if (block?.type !== 'if' || block.once) return null
  const texts = wordsOf(block.then)
  if (texts.length === 0) return null
  const asks = questionIn(block.then, [...path, { action: block.id, body: 'then' }])
  const own: TalkCase = { id: block.id, condition: block.condition, texts, asks }
  const otherwise = block.otherwise ?? []
  const behind = [...path, { action: block.id, body: 'otherwise' }]
  const first = leadingTexts(otherwise)
  if (first.length > 0) {
    return first.some(({ once }) => once) ? null : { first, firstAsks: questionIn(otherwise, behind), cases: [own] }
  }
  const next = talkOf(otherwise, behind)
  return next && { ...next, cases: [own, ...next.cases] }
}

/** `actions` with `change` made to every "If" of its talk. */
function withBlocks(actions: readonly ActionData[], change: (block: IfAction) => IfAction): ActionData[] {
  const [block, ...rest] = actions
  if (block?.type !== 'if') return [...actions]
  const isAskingOn = block.otherwise?.[0]?.type === 'if'
  return [change(isAskingOn ? { ...block, otherwise: withBlocks(block.otherwise ?? [], change) } : block), ...rest]
}

/** `actions` with the text `id` of its talk replaced by `change(it)`. */
function withTexts(
  actions: readonly ActionData[],
  id: string,
  change: (held: ShowTextAction) => ActionData[],
): ActionData[] {
  const inside = (list: ActionData[]) =>
    list.flatMap((action) => (action.id === id && action.type === 'show-text' ? change(action) : [action]))
  return withBlocks(actions, (block) => ({
    ...block,
    // biome-ignore lint/suspicious/noThenProperty: `then` is the authored JSON key of an `if` block
    then: inside(block.then),
    ...(block.otherwise && { otherwise: inside(block.otherwise) }),
  }))
}

export const withWords = (actions: readonly ActionData[], id: string, text: LocalizedText): ActionData[] =>
  withTexts(actions, id, (held) => [{ ...held, text }])

/** `actions` with an empty line behind the text `id`, said by the same one. */
export function withLineAfter(actions: readonly ActionData[], id: string): { actions: ActionData[]; id: string } {
  const made = makeActionId('show-text', collectActionIds(actions))
  const line = ({ speaker }: ShowTextAction): ShowTextAction => ({
    id: made,
    type: 'show-text',
    text: '',
    ...(speaker !== undefined && { speaker }),
  })
  return { actions: withTexts(actions, id, (held) => [held, line(held)]), id: made }
}

export const withoutLine = (actions: readonly ActionData[], id: string): ActionData[] =>
  withTexts(actions, id, () => [])

/** `actions` with the question `id` asking `condition`; a thing to hand over stays what is asked for. */
export const withCondition = (
  actions: readonly ActionData[],
  id: string,
  condition: Condition,
  items: readonly ItemChoice[],
): ActionData[] => withBlocks(actions, (block) => (block.id === id ? askingFor(block, condition, items) : block))

/** Whether one more question may stand before those there are: blocks nest only so deep. */
export function mayAskMore(actions: readonly ActionData[]): boolean {
  return actions.length > 0 && fitsInto(actions[0], { depth: 1 })
}

/** `actions` with one more question, asked before the others, and an empty line to say then. */
export function withCase(
  actions: readonly ActionData[],
  condition: Condition,
): { actions: ActionData[]; id: string } | null {
  const [talk, ...rest] = actions
  const said = talkOf(actions)?.first[0]
  if (!talk || !said || !mayAskMore(actions)) return null
  const taken = collectActionIds(actions)
  const block: IfAction = {
    id: makeActionId('if', taken),
    type: 'if',
    condition,
    // biome-ignore lint/suspicious/noThenProperty: `then` is the authored JSON key of an `if` block
    then: [
      {
        id: makeActionId('show-text', taken),
        type: 'show-text',
        text: '',
        ...(said.speaker !== undefined && { speaker: said.speaker }),
      },
    ],
    otherwise: [talk],
  }
  return { actions: [block, ...rest], id: block.id }
}

/** A talk without one of its cases, and what goes with that. */
export interface WithoutCase {
  readonly actions: ActionData[]
  readonly texts: readonly ShowTextAction[]
  /** What else happened then: a gift, a flag, the item that is handed over. */
  readonly others: readonly ActionData[]
}

/** `actions` without the case `id`: what is said otherwise takes the place of its question. `null` where there is no such case. */
export function withoutCase(actions: readonly ActionData[], id: string): WithoutCase | null {
  const texts = talkOf(actions)?.cases.find((held) => held.id === id)?.texts
  const [block, ...rest] = actions
  if (!texts || block?.type !== 'if') return null
  const otherwise = block.otherwise ?? []
  if (block.id === id) {
    return {
      actions: [...otherwise, ...rest],
      texts,
      others: block.then.filter((action) => !texts.some((text) => text.id === action.id)),
    }
  }
  const inner = withoutCase(otherwise, id)
  return inner && { ...inner, actions: [{ ...block, otherwise: inner.actions }, ...rest] }
}
