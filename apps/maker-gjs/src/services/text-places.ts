import {
  type EntityDefinition,
  type GameProjectData,
  type ItemDefinition,
  type LocalizedText,
  type MapData,
  nameText,
  ownText,
  type RoutineDefinition,
  sameJsonValue,
  speakerNamed,
  type TaskData,
  type TextPlace,
  speakerCalled,
  textLanguages,
  textPlaces,
  withPlaceText,
} from '@pixelrpg/engine'

import type { GameMaps } from './game-maps.ts'
import type { PlacementChange } from './own-map-edit.ts'
import type { EntityLibraryChangeSource } from './project-store-events.ts'

/** The slice of the `ProjectStore` that texts are read and written through. */
export interface TextsStore {
  readonly data: GameProjectData | null
  mapDatas(): readonly MapData[]
  findEntity(id: string): EntityDefinition | null
  upsertEntity(entity: EntityDefinition, source: EntityLibraryChangeSource): unknown
  items(): readonly ItemDefinition[]
  upsertItem(item: ItemDefinition): unknown
  routines(): readonly RoutineDefinition[]
  upsertRoutine(routine: RoutineDefinition): unknown
  tasks(): readonly TaskData[]
  upsertTask(task: TaskData): unknown
  setGameName(text: LocalizedText): boolean
  readonly maps: Pick<GameMaps, 'setMapName'>
  changePlacement(mapId: string, placementId: string, change: PlacementChange): boolean
  /** Save and say what `run` changes once, and make it one step on the open map. */
  asOneStep<T>(run: () => T): T
}

/** Another text for a place. */
export interface PlaceText {
  readonly place: TextPlace
  readonly text: LocalizedText
}

/** Write `text` where `place` says, in the library or on a map. `false` when no text is there any more. */
export function writeTextAt(store: TextsStore, place: TextPlace, text: LocalizedText): boolean {
  return writeOwner(store, [{ place, text }], 'game')
}

/** {@link writeTextAt} for several, as one step: whoever has more than one of them is written once. */
export function writeTexts(store: TextsStore, texts: readonly PlaceText[], source: EntityLibraryChangeSource): void {
  const byOwner = Map.groupBy(texts, ({ place: { owner, placement } }) =>
    JSON.stringify(placement ? [placement.mapId, placement.placementId] : [owner.kind, owner.id, null]),
  )
  if (byOwner.size === 0) return
  store.asOneStep(() => {
    for (const own of byOwner.values()) writeOwner(store, own, source)
  })
}

/** Write `texts`, which are all of one entry of the project or of one thing on a map. */
function writeOwner(store: TextsStore, texts: readonly PlaceText[], source: EntityLibraryChangeSource): boolean {
  const [{ place, text: first }] = texts
  const { owner, placement } = place
  const languages = textLanguages(store.data)
  const written = <T extends object>(holder: T): T | null => {
    const next = texts.reduce((now, one) => withPlaceText(now, one.place, one.text, languages) ?? now, holder)
    return next === holder ? null : next
  }
  if (placement) return store.changePlacement(placement.mapId, placement.placementId, written)
  const put = <T extends object>(holder: T | null | undefined, upsert: (next: T) => unknown): boolean => {
    const next = holder ? written(holder) : null
    return next !== null && upsert(next) !== null
  }
  const byId = <T extends { id: string }>(list: readonly T[]) => list.find(({ id }) => id === owner.id)
  switch (owner.kind) {
    case 'thing':
      return put(store.findEntity(owner.id), (entity) => store.upsertEntity(entity, source))
    case 'item':
      return put(byId(store.items()), (item) => store.upsertItem(item))
    case 'routine':
      return put(byId(store.routines()), (routine) => store.upsertRoutine(routine))
    case 'task':
      return put(byId(store.tasks()), (task) => store.upsertTask(task))
    case 'game':
      return store.setGameName(first)
    case 'map':
      return store.maps.setMapName(owner.id, first)
    default:
      return false
  }
}

/**
 * Somebody of the library was `previous` until now: whoever speaks under
 * that name speaks under the new one, in every language it changed in: in the
 * words a map keeps for itself, in
 * scenes and in routines. A map can give its own name to a person, who then
 * keeps it there. When somebody else has the old name too, only the words of
 * the renamed one follow, for the others may be theirs. `source`: who gave the name, and shows it already.
 */
export function speakersFollow(store: TextsStore, previous: EntityDefinition, source: EntityLibraryChangeSource): void {
  const { data } = store
  const { id, name: before } = previous
  const now = store.findEntity(id)
  if (!data || !before || !now?.name || (before === now.name && sameJsonValue(previous.names, now.names))) return
  const languages = textLanguages(data)
  const [old, words] = [nameText(previous, languages), nameText(now, languages)]
  // Only another of its words is the first one now.
  if (sameJsonValue(old, words)) return
  const maps = store.mapDatas()
  const isShared = data.entityLibrary?.some((other) => other.id !== id && other.name === before)
  const things = new Map(
    maps.flatMap((map) => (map.objectPlacements ?? []).map((thing) => [`${map.id} ${thing.id}`, thing] as const)),
  )
  const texts: PlaceText[] = []
  for (const place of textPlaces(data, maps)) {
    if (place.path.at(-1) !== 'speaker') continue
    const thing = place.placement && things.get(`${place.placement.mapId} ${place.placement.placementId}`)
    const isOwn = thing ? thing.defId === id : place.owner.kind === 'thing' && place.owner.id === id
    if (thing?.overrides?.name === before || (isShared && !isOwn)) continue
    const translated = speakerCalled(place.text, old, words, languages)
    const speaker = before === now.name ? translated : speakerNamed(translated, before, now.name)
    if (speaker !== place.text) texts.push({ place, text: speaker })
  }
  writeTexts(store, texts, source)
}

/**
 * Another language is the first one since `before`: the editor calls the game,
 * its maps and its figures by their words in it. What has none stays as it is.
 */
export function namesFollowLanguage(store: TextsStore, before: string): void {
  const { data } = store
  if (!data) return
  const languages = textLanguages(data)
  const texts = textPlaces(data, store.mapDatas()).filter(({ isName, text }) => {
    const words = isName && ownText(text, languages.default, languages)
    return words && words !== ownText(text, before, languages)
  })
  writeTexts(
    store,
    texts.map((place) => ({ place, text: place.text })),
    'game',
  )
}
