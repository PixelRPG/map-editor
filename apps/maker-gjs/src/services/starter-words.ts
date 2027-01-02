/**
 * A new game begins with one language, that of the app: nobody is told that
 * words are missing in one they never asked for. What the starter says in its
 * other languages comes back when somebody adds one of them.
 */

import {
  applyLanguagesSet,
  type GameProjectData,
  gameNamed,
  isTextMissing,
  listedLocales,
  type Named,
  nameText,
  ownText,
  projectTexts,
  textLanguages,
  textPlaces,
  withGameNames,
  withLocaleText,
  withNameText,
  withPlaceText,
} from '@pixelrpg/engine'
import { type PlaceText, type TextsStore, writeTexts } from './text-places.ts'

/** Leave `project` with `locale` alone, or with its own first language where it has no such words. */
export function speakOnly(project: GameProjectData, locale: string): void {
  const before = textLanguages(project)
  const listed = listedLocales(project.languages)
  const only = listed.includes(locale) ? locale : listed[0]
  const after = { default: only, others: [], plain: only }
  for (const place of textPlaces(project)) {
    const words = ownText(place.text, only, before)
    if (place.owner.kind !== 'thing' || typeof place.text === 'string' || !words) continue
    project.entityLibrary = project.entityLibrary?.map((entity) =>
      entity.id === place.owner.id ? (withPlaceText(entity, place, words, after) ?? entity) : entity,
    )
  }
  project.languages = { default: only, others: [] }
  delete project.plainTextLanguage
}

/**
 * Make `languages` those of `project`. The editor then calls the game, its maps
 * and its things by their words in the first one, as `namesFollowLanguage` does
 * in an open game: a list that says "Chest" is no help to who looks for a "Truhe".
 */
export function speakFirstIn(project: GameProjectData, languages: NonNullable<GameProjectData['languages']>): void {
  const before = textLanguages(project)
  if (!applyLanguagesSet(project, languages)) return
  const after = textLanguages(project)
  const called = <T extends Named>(named: T): T => withNameText(named, nameText(named, before), after)
  project.maps = project.maps.map(called)
  project.entityLibrary = project.entityLibrary?.map(called)
  const game = called(gameNamed(project))
  if (!game.names) return
  project.name = game.name ?? project.name
  project.properties = withGameNames(project.properties ?? {}, game)
}

/** Say in `locale` what still stands there as `starter` wrote it. Words somebody changed are theirs to translate. */
export function giveStarterWords(store: TextsStore, starter: GameProjectData, locale: string): void {
  const languages = textLanguages(store.data)
  const theirs = textLanguages(starter)
  const known = new Map<string | undefined, string | undefined>()
  for (const text of projectTexts(starter)) {
    const words = ownText(text, languages.default, theirs)
    if (words) known.set(words, ownText(text, locale, theirs))
  }
  const texts: PlaceText[] = []
  for (const place of store.data ? textPlaces(store.data, store.mapDatas()) : []) {
    const words = known.get(ownText(place.text, languages.default, languages))
    if (words && isTextMissing(place.text, locale, languages))
      texts.push({ place, text: withLocaleText(place.text, locale, words, languages) })
  }
  writeTexts(store, texts, 'game')
}
