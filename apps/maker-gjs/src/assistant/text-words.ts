import {
  isTextMissing,
  listedLocales,
  localesOfText,
  ownText,
  type TextLanguages,
  textLanguages,
  type TextPlace,
  textPlaces,
} from '@pixelrpg/engine'

import { usageOwnerLookup } from '../services/usage-owner.model.ts'
import type { GameFacts } from './game-facts.ts'
import { called, oneNamed } from './game-names.ts'

/** Whoever or whatever has words in the game: somebody, an item, a task, a map, the game itself. */
interface Holder {
  readonly id: string
  readonly name: string
  readonly texts: readonly TextPlace[]
}

/** All one can read in the game: of one holder every text, of the whole game how many there are and which are missing. */
export function textWords(facts: GameFacts, of?: string): string {
  const languages = textLanguages(facts.data)
  const holders = holdersOf(facts)
  if (of !== undefined) return linesOf(oneNamed('words of', holders, of), languages)
  const locales = listedLocales(languages)
  const texts = holders.flatMap((holder) => holder.texts)
  const holes = holders.flatMap((holder) =>
    holder.texts.flatMap((place) => {
      const without = locales.filter((locale) => isTextMissing(place.text, locale, languages))
      return without.length > 0 ? [`${called(holder)}, ${lineOf(place, languages)}`] : []
    }),
  )
  return [
    `${texts.length} texts in ${locales.join(', ')}. ${holes.length > 0 ? `${holes.length} are not in every language:` : 'None is missing in any language.'}`,
    ...holes,
    'How many each has; "of" with one of them tells all its words:',
    holders.map((holder) => `${called(holder)} ${holder.texts.length}`).join(' · '),
  ].join('\n')
}

/** A text that has no words in one language. */
export interface MissingText {
  /** Whose it is and what it says in the others. */
  readonly words: string
  /** One that may be the same in all languages on purpose, and is missing until somebody says so. */
  readonly isName: boolean
  /** The same for a text that only moved: a line more above it is no news about it. */
  readonly mark: string
}

/** Every text without words in `locale`, those of one holder together. */
export function missingTexts(facts: GameFacts, locale: string): MissingText[] {
  const languages = textLanguages(facts.data)
  return holdersOf(facts).flatMap((holder) =>
    holder.texts
      .filter(({ text }) => isTextMissing(text, locale, languages))
      .map((place) => ({
        words: `${called(holder)}, ${kindOf(place)}: ${wordsThere(place, languages)}`,
        isName: kindOf(place) === 'name',
        mark: JSON.stringify([place.owner, place.placement, kindOf(place), place.text]),
      })),
  )
}

/** Longer than this, only its beginning is told: enough to find it again. */
const LONGEST = 60

/** What it says in the first language that has words for it. */
function wordsThere({ text }: TextPlace, languages: TextLanguages): string {
  for (const locale of localesOfText(text, languages)) {
    const own = ownText(text, locale, languages)?.replace(/\s+/g, ' ')
    if (own)
      return `${locale} ${JSON.stringify(own.length > LONGEST ? `${own.slice(0, LONGEST - 1).trimEnd()}…` : own)}`
  }
  return ''
}

/** An id is unique per kind only, so an item and a person with one id are told together. */
function holdersOf({ data, maps }: GameFacts): Holder[] {
  const ownerOf = usageOwnerLookup({ project: data, maps, characterIds: [] })
  return [...Map.groupBy(textPlaces(data, maps), ({ owner }) => owner.id)].map(([id, texts]) => {
    const [{ owner, placement }] = texts
    const place = { owner, mapId: placement?.mapId ?? null, placementId: placement?.placementId ?? null }
    const map = owner.kind === 'map' ? data.maps.find((one) => one.id === id)?.name : undefined
    return { id, name: map ?? ownerOf(place).ownerName, texts }
  })
}

function linesOf({ id, name, texts }: Holder, languages: TextLanguages): string {
  // Who speaks stands behind each sentence, and is the same most of the time: told before it, and only when new.
  const lines: string[] = []
  let speaker = ''
  for (const place of texts) {
    const line = lineOf(place, languages)
    if (place.path.at(-1) !== 'speaker') lines.push(line)
    else if (line !== speaker) {
      speaker = line
      lines.splice(-1, 0, line)
    }
  }
  return [`The words of ${called({ id, name })}, as they stand in the game:`, ...lines].join('\n')
}

/** `label`, or `text (only in village)` where one placement has words of its own. */
function kindOf({ path, placement }: TextPlace): string {
  const kind = path.findLast((key) => typeof key === 'string') ?? 'text'
  return `${kind}${placement ? ` (only in ${placement.mapId})` : ''}`
}

function lineOf(place: TextPlace, languages: TextLanguages): string {
  const { text } = place
  const words = listedLocales(languages).map((locale) => {
    const own = ownText(text, locale, languages)
    return own ? `${locale} ${JSON.stringify(own)}` : `${locale} IS MISSING`
  })
  return `${kindOf(place)}: ${words.join(' | ')}`
}
