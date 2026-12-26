import type { ActionData, Condition, LocalizedText } from '@pixelrpg/engine'

import { fitsInto } from './branch-moves.model.ts'
import { collectActionIds, type IfAction, leadingTexts, makeActionId } from './event-action-model.ts'

/** What a `dialogue` component holds. */
export interface Words {
  lines: LocalizedText[]
  speaker?: LocalizedText
}

/** Where in `actions` the talk ends that begins with the words: behind its last text or question. */
function endOfTalk(actions: readonly ActionData[]): number {
  const tooDeep = actions.findIndex((action) => !fitsInto(action, OTHERWISE))
  const movable = tooDeep < 0 ? actions : actions.slice(0, tooDeep)
  return movable.findLastIndex(({ type }) => type === 'show-text' || type === 'ask') + 1
}

/** The first list of a thing is at 0, and may ask. */
const OTHERWISE = { depth: 1, questions: true }

/**
 * "Say something else when…": `actions` with the words of the thing in them, as
 * a question. What it says now becomes "Otherwise", with the question it asks
 * after that and its answers: it is one talk. "Then" waits for the other words.
 * It is the same "Only if" and "Show text" a person can build by hand, so no
 * data is new.
 */
export function withOtherWords(
  words: Readonly<Words>,
  actions: readonly ActionData[],
  condition: Condition,
): [IfAction, ...ActionData[]] {
  const taken = collectActionIds(actions)
  const idFor = (type: ActionData['type']) => {
    const id = makeActionId(type, taken)
    taken.add(id)
    return id
  }
  const say = (text: LocalizedText): ActionData => ({
    id: idFor('show-text'),
    type: 'show-text',
    text,
    ...(words.speaker === undefined ? {} : { speaker: words.speaker }),
  })
  const said = words.lines.filter((line) => line !== '')
  const end = endOfTalk(actions)
  const block: IfAction = {
    id: idFor('if'),
    type: 'if',
    condition,
    // biome-ignore lint/suspicious/noThenProperty: `then` is the authored JSON key of an `if` block
    then: [say('')],
    otherwise: [...(said.length > 0 || end > 0 ? said : ['']).map(say), ...actions.slice(0, end)],
  }
  return [block, ...actions.slice(end)]
}

/** All a line of a `dialogue` can hold of a text in a list. */
const LINE_KEYS = new Set(['id', 'type', 'text', 'speaker'])

/**
 * The way back from {@link withOtherWords}: the words `actions` begins with as
 * plain words of the thing, and what happens after them. `null` where they say
 * more than plain words can.
 */
export function asPlainWords(actions: readonly ActionData[]): { words: Words; actions: ActionData[] } | null {
  const texts = leadingTexts(actions)
  if (texts.length === 0) return null
  const [{ speaker }] = texts
  const isPlain = texts.every(
    (text) =>
      Object.keys(text).every((key) => LINE_KEYS.has(key)) && JSON.stringify(text.speaker) === JSON.stringify(speaker),
  )
  if (!isPlain) return null
  const lines = texts.map(({ text }) => text)
  return { words: { lines, ...(speaker !== undefined && { speaker }) }, actions: actions.slice(texts.length) }
}
