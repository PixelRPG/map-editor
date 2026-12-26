import type { ActionData, LocalizedText } from '@pixelrpg/engine'

/**
 * The words on a thing: a letter, a sign on a bottle. They are the text the
 * list of its use begins with, so a player reads them from the bag, and the
 * page of texts and languages knows them like every other text.
 */

/** Whether `action` is a text that belongs to nobody: what stands on the item, not what somebody says about it. */
function isWritten(action: ActionData | undefined): action is ActionData & { type: 'show-text'; text: LocalizedText } {
  return action?.type === 'show-text' && action.speaker === undefined
}

/** What is written on an item with this list; `undefined` while its use begins with something else. */
export function wordsOn([first]: readonly ActionData[]): LocalizedText | undefined {
  return isWritten(first) ? first.text : undefined
}

/**
 * `actions` with `text` written on the item, before all that using it does.
 * Once no language has words left, the text goes. `id` is for a new one.
 */
export function withWordsOn(actions: readonly ActionData[], text: LocalizedText, id: string): ActionData[] {
  const [first, ...rest] = actions
  const old = isWritten(first) ? first : null
  const others = old ? rest : actions
  const isEmpty = (typeof text === 'string' ? [text] : Object.values(text)).every((words) => words.trim() === '')
  if (isEmpty) return [...others]
  return [old ? { ...old, text } : { id, type: 'show-text', text }, ...others]
}
