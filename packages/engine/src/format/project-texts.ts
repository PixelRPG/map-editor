import { BUILT_IN_COMPONENT_SPECS } from '../entity/registry.ts'
import type { ComponentSpecRegistry } from '../entity/component-spec.ts'
import { resolvePlacementDefinition } from '../entity/data-access.ts'
import type { ActionData, EntityDefinition, GameProjectData, LocalizedText, MapData } from '../types'
import {
  isLocalizedText,
  listedLocales,
  localesOfText,
  ownText,
  gameNamed,
  type Named,
  nameText,
  rawNamedBodies,
  type TextLanguages,
  textLanguages,
} from '../types/data/index'
import { placementOwner, type UsageOwner } from './usage-owner'

/** Keys and indices that lead from the object holding a text to the text. */
export type TextPath = readonly (string | number)[]

/**
 * One authored text and where it stands. `owner` says whose it is,
 * `path` starts at the object that holds it: the library entry, item,
 * routine or task named by `owner`, or the placement named by `placement`.
 */
export interface TextPlace {
  readonly owner: UsageOwner
  /** Set when the text is in a placement's own data, on a map. */
  readonly placement?: { readonly mapId: string; readonly placementId: string }
  readonly path: TextPath
  readonly text: LocalizedText
  /** It is a name with its languages beside it, see `Named`; `path` leads to the name. */
  readonly isName?: true
}

/** A text of one holder, before it is said whose it is. */
type Found = Pick<TextPlace, 'path' | 'text' | 'isName'>

/** What carries authored components: a library entry, a placement's inline definition, a placement's overrides. */
interface TextSource {
  components?: readonly unknown[]
  states?: readonly { components?: readonly unknown[] }[]
}

function add(found: Found[], path: TextPath, text: unknown): void {
  if (isLocalizedText(text)) found.push({ path, text })
}

/** An unnamed thing has nothing to translate. */
function addName(found: Found[], path: TextPath, named: Named, languages: TextLanguages): void {
  if (named.name?.trim()) found.push({ path: [...path, 'name'], text: nameText(named, languages), isName: true })
}

/**
 * Whether a player can read what `def` is called: the hero and whoever may
 * come along are on the team page. A sign or an enemy is nowhere called by its name.
 */
export function isNameShown(def: Pick<EntityDefinition, 'id' | 'components'>, heroId?: string): boolean {
  const has = (type: string) => def.components?.some((component) => component?.type === type)
  return def.id === heroId || (!!has('movement') && !has('hostile'))
}

function visitActions(found: Found[], path: TextPath, list: unknown): void {
  if (!Array.isArray(list)) return
  ;(list as readonly ActionData[]).forEach((action, i) => {
    const at = [...path, i]
    if (action?.type === 'show-text') {
      add(found, [...at, 'text'], action.text)
      add(found, [...at, 'speaker'], action.speaker)
    } else if (action?.type === 'ask') {
      add(found, [...at, 'prompt'], action.prompt)
      action.options?.forEach((option, o) => {
        add(found, [...at, 'options', o, 'label'], option.label)
        visitActions(found, [...at, 'options', o, 'actions'], option.actions)
      })
    } else {
      if (action?.type === 'end-game') add(found, [...at, 'text'], action.text)
      // A block's bodies hold ordinary actions, so the texts inside an
      // `if` branch or a `repeat` are the same texts as anywhere else.
      for (const { body, list } of rawNamedBodies(action)) visitActions(found, [...at, body], list)
    }
  })
}

/** The text fields are the ones the component's spec declares as such; an unknown component has none. */
function visitComponents(found: Found[], path: TextPath, list: unknown, registry: ComponentSpecRegistry): void {
  if (!Array.isArray(list)) return
  list.forEach((component: Record<string, unknown> | null, i) => {
    const type = component?.type
    if (!component || typeof type !== 'string') return
    const at = [...path, i]
    if (type === 'actions') visitActions(found, [...at, 'actions'], component.actions)
    if (!Object.hasOwn(registry, type)) return
    for (const { key, input } of registry[type].fields) {
      const value = component[key]
      if (input === 'localized-text') add(found, [...at, key], value)
      else if (input === 'localized-text-list' && Array.isArray(value)) {
        value.forEach((line, l) => {
          add(found, [...at, key, l], line)
        })
      }
    }
  })
}

function visitDefinition(found: Found[], path: TextPath, def: TextSource, registry: ComponentSpecRegistry): void {
  visitComponents(found, [...path, 'components'], def.components, registry)
  def.states?.forEach((state, s) => {
    visitComponents(found, [...path, 'states', s, 'components'], state.components, registry)
  })
}

/**
 * Every authored text of the project with its place: the names of the game,
 * its maps and its figures, the entity library, items, routines, tasks, and
 * every placement on `maps` (an inline
 * definition, or the components of an override). THE one walker: whatever
 * counts, finds or rewrites texts reads it, so they cannot disagree about
 * what a text is. Sound names are not texts of the game: only the editor shows them.
 */
export function textPlaces(
  data: GameProjectData,
  maps: readonly MapData[] = [],
  registry: ComponentSpecRegistry = BUILT_IN_COMPONENT_SPECS,
): TextPlace[] {
  const places: TextPlace[] = []
  const languages = textLanguages(data)
  const library = data.entityLibrary ?? []
  const hold = (holder: Omit<TextPlace, 'path' | 'text'>, visit: (found: Found[]) => void): void => {
    const found: Found[] = []
    visit(found)
    for (const text of found) places.push({ ...holder, ...text })
  }
  hold({ owner: { kind: 'game', id: data.id } }, (found) => addName(found, [], gameNamed(data), languages))
  for (const { id, name, names } of data.maps ?? []) {
    const named = { name: name ?? maps.find((map) => map.id === id)?.name, names }
    hold({ owner: { kind: 'map', id } }, (found) => addName(found, [], named, languages))
  }
  for (const def of library) {
    hold({ owner: { kind: 'thing', id: def.id } }, (found) => {
      if (isNameShown(def, data.playerActorId)) addName(found, [], def, languages)
      visitDefinition(found, [], def, registry)
    })
  }
  for (const item of data.items ?? []) {
    hold({ owner: { kind: 'item', id: item.id } }, (found) => {
      add(found, ['name'], item.name)
      visitActions(found, ['use', 'actions'], item.use?.actions)
    })
  }
  for (const routine of data.routines ?? []) {
    hold({ owner: { kind: 'routine', id: routine.id } }, (found) => visitActions(found, ['actions'], routine.actions))
  }
  for (const task of data.tasks ?? []) {
    hold({ owner: { kind: 'task', id: task.id } }, (found) => {
      add(found, ['title'], task.title)
      add(found, ['note'], task.note)
    })
  }
  for (const map of maps) {
    for (const placement of map.objectPlacements ?? []) {
      const holder = { owner: placementOwner(placement), placement: { mapId: map.id, placementId: placement.id } }
      const def = resolvePlacementDefinition(placement, library)
      const isFigure = def !== null && isNameShown(def)
      hold(holder, (found) => {
        if (placement.inline) {
          if (isFigure) addName(found, ['inline'], placement.inline, languages)
          visitDefinition(found, ['inline'], placement.inline, registry)
        }
        if (placement.overrides) {
          if (isFigure) addName(found, ['overrides'], placement.overrides, languages)
          visitDefinition(found, ['overrides'], placement.overrides, registry)
        }
      })
    }
  }
  return places
}

/** Every authored text of one definition: its components and those of its states. */
export function definitionTexts(def: TextSource): LocalizedText[] {
  const found: Found[] = []
  visitDefinition(found, [], def, BUILT_IN_COMPONENT_SPECS)
  return found.map(({ text }) => text)
}

/** {@link textPlaces} without the places. */
export function projectTexts(data: GameProjectData, maps: readonly MapData[] = []): LocalizedText[] {
  return textPlaces(data, maps).map(({ text }) => text)
}

/** Locales some text has words in that the project does not list. Sorted, unique. */
export function unlistedLocalesOf(data: GameProjectData, maps: readonly MapData[] = []): string[] {
  const languages = textLanguages(data)
  const listed = new Set(listedLocales(languages))
  const found = new Set<string>()
  for (const text of projectTexts(data, maps)) {
    for (const code of localesOfText(text, languages)) if (!listed.has(code)) found.add(code)
  }
  return [...found].sort()
}

/**
 * Whether `text` has nothing in `locale` yet; an empty entry is still
 * missing. A text that is empty everywhere, or was emptied in the default
 * language, has nothing to translate. The default language can lack a text
 * too: its words may be older than its place at the top of the list.
 */
export function isTextMissing(text: LocalizedText, locale: string, languages: TextLanguages): boolean {
  if (ownText(text, languages.default, languages) === '') return false
  const hasWords = localesOfText(text, languages).some((code) => ownText(text, code, languages) !== '')
  return hasWords && !ownText(text, locale, languages)
}

/** How many authored texts have no wording in `locale` yet. Never blocking — another language shows instead. */
export function missingTextCount(data: GameProjectData, maps: readonly MapData[], locale: string): number {
  const languages = textLanguages(data)
  return projectTexts(data, maps).filter((text) => isTextMissing(text, locale, languages)).length
}

/** Whether the project has any authored text at all in `locale` (drives the "remove this language?" confirm). */
export function hasTextIn(data: GameProjectData, maps: readonly MapData[], locale: string): boolean {
  const languages = textLanguages(data)
  return projectTexts(data, maps).some((text) => !!ownText(text, locale, languages))
}
