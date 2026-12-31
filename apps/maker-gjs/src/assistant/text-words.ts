import {
  isTextMissing,
  listedLocales,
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

function lineOf({ text, path, placement }: TextPlace, languages: TextLanguages): string {
  const kind = path.findLast((key) => typeof key === 'string') ?? 'text'
  const words = listedLocales(languages).map((locale) => {
    const own = ownText(text, locale, languages)
    return own ? `${locale} ${JSON.stringify(own)}` : `${locale} IS MISSING`
  })
  return `${kind}${placement ? ` (only in ${placement.mapId})` : ''}: ${words.join(' | ')}`
}
