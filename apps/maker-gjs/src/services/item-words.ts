import { type ActionData, type LocalizedText, resolveText, type TextLanguages, withLocaleText } from '@pixelrpg/engine'

/**
 * The words on a thing: a letter, a sign on a bottle. They are the text the
 * list of its use begins with, so a player reads them from the bag, and the
 * page of texts and languages knows them like every other text.
 */

/** Whether `action` is a text that belongs to nobody: what stands on the item, not what somebody says about it. */
function isWritten(action: ActionData | undefined): action is ActionData & { type: 'show-text'; text: LocalizedText } {
  return action?.type === 'show-text' && action.speaker === undefined
}

/** What is written on an item with this list, in the default language; `null` when its use begins with something else. */
export function wordsOn(actions: readonly ActionData[], { default: locale }: TextLanguages): string | null {
  const [first] = actions
  if (!first) return ''
  return isWritten(first) ? resolveText(first.text, locale, locale) : null
}

/** `actions` with `words` written on the item. Without words the text goes, in every language. `id` is for a new one. */
export function withWordsOn(
  actions: readonly ActionData[],
  words: string,
  languages: TextLanguages,
  id: string,
): ActionData[] {
  const [first, ...rest] = actions
  const old = isWritten(first) ? first : null
  const others = old ? rest : actions
  if (words.trim() === '') return [...others]
  const text = withLocaleText(old?.text, languages.default, words, languages)
  return [old ? { ...old, text } : { id, type: 'show-text', text }, ...others]
}
