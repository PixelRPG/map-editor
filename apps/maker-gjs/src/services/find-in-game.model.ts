import {
  type EntityDefinition,
  effectiveLanguages,
  type GameProjectData,
  type LocalizedText,
  type MapData,
  resolvePlacementDefinition,
  resolveText,
  type TextPlace,
  textPlaces,
} from '@pixelrpg/engine'
import {
  matchOf,
  meantWords,
  type SearchedText,
  searchedText,
  type TypedWords,
  typedWords,
  type WordMatch,
} from '@pixelrpg/gjs/find-words'

import type { CheckupLink } from './game-checkup.model.ts'
import { placesOf } from './placed-things.ts'
import { isOwnSound } from './sound-bank-edit.ts'
import { type UsageOwnerRow, usageOwnerLookup } from './usage-owner.model.ts'

export type FoundKind = 'thing' | 'map' | 'setting' | 'task' | 'item' | 'scene' | 'flag' | 'sound' | 'words'

/** One row of "Find". String-free; the dialog owns the words. */
export interface FoundEntry {
  readonly kind: FoundKind
  /** The same for the same thing after the game changed. */
  readonly key: string
  /** Its name, or the words somebody says. */
  readonly title: string
  /** The map it is on, or the map itself; `null` for what is on none. */
  readonly mapId: string | null
  readonly mapName: string | null
  /** The ids of a thing on that map: a tree stands there many times and is one row. */
  readonly placementIds: readonly string[]
  /** The map a door leads to, by name: fourteen doors are told apart by it. */
  readonly leadsTo?: string
  /** What a thing looks like, or who says the words. */
  readonly definition?: EntityDefinition
  readonly itemId?: string
  readonly isHero?: boolean
  /** What a setting is at. */
  readonly now?: string
  /** Whose words these are. */
  readonly owner?: UsageOwnerRow
  /** Where a tap goes, but for a thing on a map: see {@link linkOf}. */
  readonly link: CheckupLink | null
}

interface Entry extends FoundEntry {
  readonly texts: readonly SearchedText[]
  /** What finds it too, below everything that is called so. */
  readonly alsoTexts?: readonly SearchedText[]
}

export interface FindInput {
  readonly project: GameProjectData
  readonly maps: readonly MapData[]
  readonly characterIds: readonly string[]
  readonly settings?: readonly FoundSetting[]
}

/** Something that is chosen for a map and that nobody would look for where it is. */
export interface FoundSetting {
  readonly id: string
  readonly title: string
  /** What is chosen now. */
  readonly now: string
  /** Everything somebody may type for it, with spaces between. */
  readonly words: string
  readonly link: CheckupLink
}

export interface FoundList {
  readonly entries: readonly FoundEntry[]
  /** How many more there are. */
  readonly more: number
  /** Nothing is called like that: these are one slip of the finger away. */
  readonly isGuess?: boolean
}

/** A thing by name stands above the words that speak of it. */
const KIND_ORDER: Readonly<Record<FoundKind, number>> = {
  thing: 0,
  map: 1,
  setting: 2,
  task: 3,
  item: 4,
  scene: 5,
  flag: 6,
  sound: 7,
  words: 8,
}

/** What `text` says in each language. */
export const wordsOf = (text: LocalizedText | undefined): string[] =>
  text === undefined ? [] : typeof text === 'string' ? [text] : Object.values(text)

/** Names every row already has: they are no words somebody says. */
export const isNameOnly = ({ isName, owner, path }: TextPlace): boolean =>
  isName === true ||
  path.at(-1) === 'speaker' ||
  (path.length === 1 &&
    ((owner.kind === 'item' && path[0] === 'name') || (owner.kind === 'task' && path[0] === 'title')))

interface Hit {
  readonly entry: Entry
  readonly match: WordMatch
  readonly isAlso: boolean
}

const bestMatch = (texts: readonly SearchedText[], words: TypedWords): WordMatch | null =>
  texts.reduce<WordMatch | null>((best, text) => {
    const own = matchOf(text, words)
    return own === null || (best !== null && best <= own) ? best : own
  }, null)

/** Everything in a game that can be looked for. Made once when "Find" opens and again when the game changes. */
export class GameIndex {
  private readonly _entries: readonly Entry[]

  constructor(input: FindInput) {
    this._entries = [
      ...mapEntries(input),
      ...thingEntries(input),
      ...settingEntries(input),
      ...pageEntries(input),
      ...wordEntries(input),
    ]
  }

  /** What `typed` finds, the best one first. Where that is nothing, what somebody may have meant. */
  search(typed: string, limit: number): FoundList {
    const words = typedWords(typed)
    const exact = this._hits(words)
    const meant =
      exact.length === 0
        ? meantWords(
            words,
            this._entries.flatMap(({ texts }) => texts),
          )
        : null
    const hits = meant ? this._hits(meant) : exact
    const isWords = ({ kind }: FoundEntry) => Number(kind === 'words')
    hits.sort(
      (a, b) =>
        isWords(a.entry) - isWords(b.entry) ||
        Number(a.isAlso) - Number(b.isAlso) ||
        a.match - b.match ||
        KIND_ORDER[a.entry.kind] - KIND_ORDER[b.entry.kind],
    )
    return {
      entries: hits.slice(0, limit).map(({ entry }) => entry),
      more: Math.max(0, hits.length - limit),
      ...(meant && hits.length > 0 && { isGuess: true }),
    }
  }

  private _hits(words: TypedWords): Hit[] {
    const hits: Hit[] = []
    for (const entry of this._entries) {
      const own = bestMatch(entry.texts, words)
      const match = own ?? bestMatch(entry.alsoTexts ?? [], words)
      if (match !== null) hits.push({ entry, match, isAlso: own === null })
    }
    return hits
  }

  /** Without a word: every map with what is on it, in the order of `mapIds`; a full map leaves room for the others. */
  browse(mapIds: readonly string[], limit: number): FoundList {
    const place = new Map(mapIds.map((id, i) => [id, i]))
    const onMap = Map.groupBy(
      this._entries.filter(({ kind, mapId }) => mapId !== null && (kind === 'map' || kind === 'thing')),
      ({ mapId }) => mapId ?? '',
    )
    const order = (mapId: string) => place.get(mapId) ?? mapIds.length
    const maps = [...onMap].sort(([a], [b]) => order(a) - order(b)).map(([, entries]) => entries)
    const share = Math.max(1, Math.floor(limit / Math.max(1, maps.length)))
    const entries = maps.flatMap((ofMap) => ofMap.slice(0, share)).slice(0, limit)
    return { entries, more: maps.reduce((sum, ofMap) => sum + ofMap.length, 0) - entries.length }
  }

  /** `entry` as it is by now; `null` when it is gone. */
  now({ key }: FoundEntry): FoundEntry | null {
    return this._entries.find((entry) => entry.key === key) ?? null
  }
}

/** A thing of the library on one map. */
export interface PlaceOnMap {
  readonly mapId: string
  readonly mapName: string
  readonly placementIds: readonly string[]
}

/** The maps the thing `entityId` stands on, whatever it is called there. */
export function placesOnMaps(entityId: string, maps: readonly MapData[]): PlaceOnMap[] {
  return maps.flatMap((map) => {
    const placementIds = placesOf(entityId, [map]).map(({ placement }) => placement.id)
    return placementIds.length > 0 ? [{ mapId: map.id, mapName: mapNameOf(map), placementIds }] : []
  })
}

/** Where a tap on `entry` goes. A thing that stands on its map more than once: to the next one after `selected`. */
export function linkOf(
  { link = null, mapId, placementIds }: Pick<FoundEntry, 'mapId' | 'placementIds'> & Partial<Pick<FoundEntry, 'link'>>,
  selected: string | null = null,
): CheckupLink | null {
  if (mapId === null || placementIds.length === 0) return link
  const next = placementIds[(placementIds.indexOf(selected ?? '') + 1) % placementIds.length]
  return { action: 'win.focus-placement', target: [mapId, next] }
}

const mapTexts = ({ project }: Pick<FindInput, 'project'>, map: MapData): SearchedText[] => {
  const names = project.maps?.find(({ id }) => id === map.id)?.names
  return [mapNameOf(map), ...Object.values(names ?? {})].map(searchedText)
}

/** The id of the map a door leads to; `null` for all that is no door. */
export function doorTargetOf({ components }: Pick<EntityDefinition, 'components'>): string | null {
  const door = components?.find(({ type }) => type === 'teleport') as { targetMapId?: unknown } | undefined
  return typeof door?.targetMapId === 'string' && door.targetMapId !== '' ? door.targetMapId : null
}

function mapEntries({ project, maps }: FindInput): Entry[] {
  return maps.map((map) => {
    return {
      kind: 'map',
      key: `map ${map.id}`,
      title: mapNameOf(map),
      mapId: map.id,
      mapName: mapNameOf(map),
      placementIds: [],
      link: { action: 'win.open-scene-by-id', target: map.id },
      texts: mapTexts({ project }, map),
    }
  })
}

const mapNameOf = (map: MapData): string => map.name?.trim() || map.id

function thingEntries({ project, maps, characterIds }: FindInput): Entry[] {
  const library = project.entityLibrary ?? []
  const byId = new Map(library.map((def) => [def.id, def]))
  const characters = new Set(characterIds)
  const placed = new Set<string>()
  const textsOf = remembered(({ name, names }: EntityDefinition) =>
    [name, ...Object.values(names ?? {})].map(searchedText),
  )
  const targets = new Map(maps.map((map) => [map.id, { name: mapNameOf(map), texts: mapTexts({ project }, map) }]))
  const leadOf = (definition: EntityDefinition) => {
    const target = targets.get(doorTargetOf(definition) ?? '')
    return target && { leadsTo: target.name, alsoTexts: target.texts }
  }
  const entries: Entry[] = []
  for (const map of maps) {
    const groups = new Map<string, { definition: EntityDefinition; ids: string[] }>()
    for (const placement of map.objectPlacements ?? []) {
      const { defId, overrides } = placement
      if (defId) placed.add(defId)
      // Copying a definition for each of a thousand trees would be felt.
      const definition =
        defId && !overrides ? byId.get(defId) : (resolvePlacementDefinition(placement, library) ?? undefined)
      if (!definition) continue
      // One door of the library leads somewhere else each time it is placed.
      const key = JSON.stringify([defId ?? placement.id, definition.name, doorTargetOf(definition)])
      const group = groups.get(key)
      if (group) group.ids.push(placement.id)
      else groups.set(key, { definition, ids: [placement.id] })
    }
    for (const [key, { definition, ids }] of groups) {
      entries.push({
        kind: 'thing',
        key: `thing ${map.id} ${key}`,
        title: definition.name || definition.id,
        mapId: map.id,
        mapName: mapNameOf(map),
        placementIds: ids,
        definition,
        link: null,
        ...leadOf(definition),
        texts: textsOf(definition),
      })
    }
  }
  for (const definition of library) {
    if (placed.has(definition.id)) continue
    const isCharacter = characters.has(definition.id)
    entries.push({
      kind: 'thing',
      key: `library ${definition.id}`,
      title: definition.name || definition.id,
      mapId: null,
      mapName: null,
      placementIds: [],
      definition,
      isHero: definition.id === project.playerActorId,
      link: { action: isCharacter ? 'win.open-character' : 'win.open-object', target: definition.id },
      ...leadOf(definition),
      texts: textsOf(definition),
    })
  }
  return entries
}

function settingEntries({ settings = [] }: FindInput): Entry[] {
  return settings.map(({ id, title, now, words, link }) => ({
    kind: 'setting',
    key: `setting ${id}`,
    title,
    now,
    mapId: null,
    mapName: null,
    placementIds: [],
    link,
    texts: [title, ...words.split(' ')].map(searchedText),
  }))
}

function pageEntries({ project }: FindInput): Entry[] {
  const locale = effectiveLanguages(project.languages).default
  const none = { mapId: null, mapName: null, placementIds: [] }
  const tasks = (project.tasks ?? []).map(
    ({ id, title }): Entry => ({
      ...none,
      kind: 'task',
      key: `task ${id}`,
      title: resolveText(title, locale, locale) || id,
      link: { action: 'win.edit-task', target: id },
      texts: wordsOf(title).map(searchedText),
    }),
  )
  const items = (project.items ?? []).map(
    ({ id, name }): Entry => ({
      ...none,
      kind: 'item',
      key: `item ${id}`,
      title: resolveText(name, locale, locale) || id,
      itemId: id,
      link: { action: 'win.edit-item', target: id },
      texts: wordsOf(name).map(searchedText),
    }),
  )
  const scenes = (project.routines ?? []).map(
    ({ id, name }): Entry => ({
      ...none,
      kind: 'scene',
      key: `scene ${id}`,
      title: name || id,
      link: { action: 'win.edit-routine', target: id },
      texts: [searchedText(name)],
    }),
  )
  const flags = (project.flags ?? []).map(
    ({ id, name }): Entry => ({
      ...none,
      kind: 'flag',
      key: `flag ${id}`,
      title: name || id,
      link: { action: 'win.game-section', target: 'flags', row: { kind: 'listed', id } },
      texts: [searchedText(name)],
    }),
  )
  const sounds = (project.sounds ?? []).filter(isOwnSound).map(
    ({ id, name }): Entry => ({
      ...none,
      kind: 'sound',
      key: `sound ${id}`,
      title: resolveText(name, locale, locale) || id,
      link: { action: 'win.game-section', target: 'sounds', row: { kind: 'listed', id } },
      texts: wordsOf(name).map(searchedText),
    }),
  )
  return [...tasks, ...items, ...scenes, ...flags, ...sounds]
}

/** What is said and written, from the same walk as the page of a language. */
function wordEntries({ project, maps, characterIds }: FindInput): Entry[] {
  const locale = effectiveLanguages(project.languages).default
  const ownerOf = usageOwnerLookup({ project, maps, characterIds })
  const byId = new Map((project.entityLibrary ?? []).map((def) => [def.id, def]))
  return textPlaces(project, maps).flatMap((place): Entry[] => {
    if (isNameOnly(place)) return []
    const title = resolveText(place.text, locale, locale).trim()
    if (!title) return []
    const { owner: holder, placement, path } = place
    const mapId = placement?.mapId ?? null
    const owner = ownerOf({ mapId, placementId: placement?.placementId ?? null, owner: holder })
    return [
      {
        kind: 'words',
        key: `words ${JSON.stringify([holder.kind, holder.id, placement ?? null, path])}`,
        title,
        mapId,
        mapName: owner.mapName,
        placementIds: [],
        owner,
        definition: holder.kind === 'thing' ? byId.get(holder.id) : undefined,
        link: owner.link && { ...owner.link, row: { kind: 'text', path, words: wordsOf(place.text) } },
        texts: wordsOf(place.text).map(searchedText),
      },
    ]
  })
}

function remembered<K extends object, V>(make: (of: K) => V): (of: K) => V {
  const known = new WeakMap<K, V>()
  return (of) => {
    const value = known.get(of) ?? make(of)
    known.set(of, value)
    return value
  }
}
