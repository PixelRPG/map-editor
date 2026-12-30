import type { ItemDefinition } from '../types/data/items.ts'
import { type LocalizedText, listedLocales, type ProjectLanguages, resolveText } from '../types/data/LocalizedText.ts'
import type { LeftThingsNews } from '../types/left-things.ts'
import { coins } from './menu-words.ts'

/** So many things have their name in the line; it has to be read in passing, on a phone as well. */
const NAMED_THINGS = 3

/** Who gave what to whom, in every language the game or its own words know: the names of things are part of the sentence. */
export function leftThingsWords(
  news: LeftThingsNews,
  items: readonly ItemDefinition[],
  languages?: ProjectLanguages,
): LocalizedText {
  const locales = listedLocales(languages)
  const [fallback] = locales
  const sentence = (locale: string): string => {
    const nameOf = (itemId: string) =>
      resolveText(items.find(({ id }) => id === itemId)?.name ?? itemId, locale, fallback)
    return resolveText(sentenceOf(news, nameOf), locale, fallback)
  }
  return Object.fromEntries([...new Set([...locales, 'en', 'de'])].map((locale) => [locale, sentence(locale)]))
}

function sentenceOf(news: LeftThingsNews, nameOf: (itemId: string) => string): { en: string; de: string } {
  const { way, number, name, to, isLess } = news
  const who = { en: name ?? `Player ${number}`, de: name ?? `Nummer ${number}` }
  const { en, de } = listOf(news, nameOf)
  if (way === 'over') {
    return {
      en: `${who.en} gives ${to === undefined ? 'you' : `player ${to}`}: ${en}`,
      de: `${who.de} gibt ${to === undefined ? 'dir' : `Nummer ${to}`}: ${de}`,
    }
  }
  if (en === '') {
    return { en: `${who.en}'s things are all gone`, de: `Die Sachen von ${who.de} sind alle weg` }
  }
  return {
    en: `${who.en} gets back: ${en}${isLess ? '. The rest is gone' : ''}`,
    de: `${who.de} bekommt zurück: ${de}${isLess ? '. Der Rest ist weg' : ''}`,
  }
}

function listOf({ gold, items }: LeftThingsNews, nameOf: (itemId: string) => string): { en: string; de: string } {
  const all = [
    ...(gold > 0 ? [coins(gold)] : []),
    ...items.map(({ itemId, qty }) => {
      const count = qty > 1 ? `${qty} × ` : ''
      return { en: `${count}“${nameOf(itemId)}”`, de: `${count}„${nameOf(itemId)}“` }
    }),
  ]
  // "And 1 more" would take as much room as the name.
  const named = all.length > NAMED_THINGS + 1 ? all.slice(0, NAMED_THINGS) : all
  const more = all.length - named.length
  return {
    en: named.map(({ en }) => en).join(', ') + (more > 0 ? ` and ${more} more things` : ''),
    de: named.map(({ de }) => de).join(', ') + (more > 0 ? ` und noch ${more} Sachen` : ''),
  }
}
