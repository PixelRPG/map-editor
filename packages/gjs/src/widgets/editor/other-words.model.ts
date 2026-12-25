import type { ActionData, Condition, LocalizedText } from '@pixelrpg/engine'

import { collectActionIds, type IfAction, makeActionId } from './event-action-model.ts'

/** What a `dialogue` component holds. */
export interface Words {
  lines: LocalizedText[]
  speaker?: LocalizedText
}

/**
 * "Say something else when…": the words of a thing as a question. What it says
 * now becomes "Otherwise", and "Then" waits for the other words. It is the same
 * "Only if" and "Show text" a person can build by hand, so no data is new.
 */
export function wordsByCondition(
  words: Readonly<Words>,
  actions: readonly ActionData[],
  condition: Condition,
): IfAction {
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
  return {
    id: idFor('if'),
    type: 'if',
    condition,
    // biome-ignore lint/suspicious/noThenProperty: `then` is the authored JSON key of an `if` block
    then: [say('')],
    otherwise: (said.length > 0 ? said : ['']).map(say),
  }
}
