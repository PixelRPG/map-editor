import type { Gain } from '../components/gain-news.component.ts'
import type { ItemDefinition } from '../types/data/items.ts'
import { type LocalizedText, listedLocales, type ProjectLanguages, resolveText } from '../types/data/LocalizedText.ts'
import { goldGained, itemGained, nowInUse, WAY_OPENED } from './menu-words.ts'

/** What the player got, in every language the game or its own words know: the name of a thing is part of the sentence. */
export function gainWords(
  { itemId, qty, isInUse, ways }: Gain,
  items: readonly ItemDefinition[],
  languages?: ProjectLanguages,
): LocalizedText {
  if (ways) return WAY_OPENED
  if (itemId === null) return goldGained(qty)
  const locales = listedLocales(languages)
  const [fallback] = locales
  const label = items.find(({ id }) => id === itemId)?.name ?? itemId
  const sentence = (locale: string): string => {
    const name = resolveText(label, locale, fallback)
    return resolveText(isInUse ? nowInUse(name) : itemGained(name, qty), locale, fallback)
  }
  return Object.fromEntries([...new Set([...locales, 'en', 'de'])].map((locale) => [locale, sentence(locale)]))
}
