import {
  basePlacementDefinition,
  type ComponentData,
  definitionCanTalk,
  definitionCanWalk,
  nameText,
  resolvePlacementDefinition,
  type MapData,
  effectiveGameSystems,
  effectiveLanguages,
  type EntityDefinition,
  type FlagKind,
  type FlagScope,
  type GameProjectData,
  gearSlot,
  isPerson,
  isScenery,
  itemPicture,
  type LocalizedText,
  type MapReference,
  resolveText,
  type RoutineDefinition,
  routineEndsIn,
  routinesRunBy,
  type SlotId,
  type SpriteRef,
  type TaskData,
  type TextLanguages,
  textLanguages,
} from '@pixelrpg/engine'
import { isWeapon } from './new-item.ts'
import { drawnFirst, isDrawnSheet, nameOfDrawn } from './drawn-sheets.ts'
import { spriteSetLabel, type SpriteSetNaming } from './figures.ts'

/**
 * Pure entity-library reads behind `ProjectStore`. gi-free so they unit-test
 * under the node target; the store keeps persistence, broadcast and
 * event ordering.
 */

/** The game system that lets somebody come along with the hero. */
const FRIENDS = 'companion'
const SOUND = 'audio'
const MOODS = 'atmosphere'
/** The one with enemies to beat on the map. */
const FIGHTING = 'combat-action'

/** One choice in a component inspector's ref picker. */
export interface RefOption {
  value: string
  label: string
}

/** A set of pictures; those with the same `group` are one entry where one chooses. */
export type PictureSetOption = RefOption & { group?: string }

/** An item as the pickers list it, with what it looks like. */
export type ItemOption = RefOption & {
  picture?: SpriteRef
  isKey?: true
  isWeapon?: true
  slot?: SlotId
  drawnFor?: readonly string[]
}

/** A flag as the pickers list it; `kind` picks the editor of its value, `own` says that each thing has its own of it. */
export type FlagOption = RefOption & { kind?: FlagKind; own?: boolean }

/** A routine as the pickers list it, with what the "may it stand here" rules read. */
export type RoutineOption = RefOption & { runs: string[]; ends: boolean; empty: boolean }

/** The entity definition with the given id, or `null`. */
export function findEntityById(entities: readonly EntityDefinition[], id: string): EntityDefinition | null {
  return entities.find((e) => e.id === id) ?? null
}

/** A thing on a map, as the pickers list it. A copied map keeps its ids, so an id can show up once per map. */
export type PlacementOption = RefOption & {
  mapId: string
  mapName: string
  tileX: number
  tileY: number
  /** Whether a move route can walk it; absent for a thing whose definition is gone. */
  walks?: boolean
  /** Whether the player can talk to it; absent for a thing whose definition is gone. */
  talks?: boolean
  /** It has a picture and does nothing. */
  scenery?: boolean
  /** The definition it is made from, which is who it is on every map. */
  entityId?: string
  /** The name of that definition, where it has another one here. */
  entityName?: string
  visual?: ComponentData
}

/** Every thing placed on the loaded maps, by the name it goes by there (`''` for one without a name). */
export function placementChoices(
  maps: Iterable<MapData>,
  library: readonly EntityDefinition[],
  routines: readonly RoutineDefinition[] = [],
): PlacementOption[] {
  return [...maps].flatMap((map) =>
    (map.objectPlacements ?? []).map((placement) => {
      const definition = resolvePlacementDefinition(placement, library)
      const base = basePlacementDefinition(placement, library)?.name.trim()
      const visual = definition?.components.find(({ type }) => type === 'visual')
      return {
        value: placement.id,
        label: definition?.name.trim() ?? '',
        mapId: map.id,
        mapName: map.name?.trim() || map.id,
        tileX: placement.tileX,
        tileY: placement.tileY,
        ...(definition && {
          walks: definitionCanWalk(definition),
          talks: definitionCanTalk(definition, routines),
          scenery: isScenery(definition),
          entityId: definition.id,
          ...(base !== definition.name.trim() && { entityName: base }),
          ...(visual && { visual }),
        }),
      }
    }),
  )
}

/**
 * Project ref-picker options for the component inspectors: every map by
 * id, and every loaded sprite set as a selectable appearance. Falls back
 * to the id as the label wherever a display name is missing.
 */
export function buildRefOptions(
  maps: readonly MapReference[] | undefined,
  spriteSets: ReadonlyMap<string, { data?: SpriteSetNaming }> | undefined,
  languages?: TextLanguages,
  flags?: readonly { id: string; name: string; kind?: FlagKind; scope?: FlagScope }[],
  items?: readonly ItemOption[],
  routines: readonly RoutineDefinition[] = [],
  placements?: readonly PlacementOption[],
): {
  maps: RefOption[]
  appearances: PictureSetOption[]
  languages?: TextLanguages
  flags: FlagOption[]
  items: ItemOption[]
  routines: RoutineOption[]
  placements: PlacementOption[]
} {
  const routineEnds = routineEndsIn(routines)
  return {
    items: [...(items ?? [])],
    routines: routines.map((r) => ({
      value: r.id,
      label: r.name,
      runs: routinesRunBy(routines, r.id),
      ends: routineEnds(r.id),
      empty: r.actions.length === 0,
    })),
    placements: [...(placements ?? [])],
    ...(languages ? { languages } : {}),
    flags: (flags ?? []).map(({ id, name, kind, scope }) => ({
      value: id,
      label: name,
      ...(kind && { kind }),
      ...(scope === 'thing' && { own: true }),
    })),
    maps: (maps ?? []).map((m) => ({ value: m.id, label: m.name ?? m.id })),
    appearances: appearanceOptions(spriteSets ?? new Map()),
  }
}

/** Every set of pictures, those somebody drew first and as one group: they look for their picture, not for a file. */
function appearanceOptions(spriteSets: ReadonlyMap<string, { data?: SpriteSetNaming }>): PictureSetOption[] {
  const sets = [...spriteSets].map(([id, { data }]) => ({ id, label: spriteSetLabel(id, data) }))
  const group = nameOfDrawn(sets, ({ label }) => label)
  return drawnFirst(sets).map(({ id, label }) => ({ value: id, label, ...(isDrawnSheet({ id }) && { group }) }))
}

/** What the action lists have to know about the game systems; each is said only while it holds. */
export function systemsOption(project: Pick<GameProjectData, 'gameSystems'> | undefined): {
  friendsOff?: true
  soundOff?: true
  moodsOff?: true
  hasFights?: true
} {
  const systems = new Set(project && effectiveGameSystems(project).map(({ id }) => id))
  return {
    ...(project && !systems.has(FRIENDS) && { friendsOff: true }),
    ...(project && !systems.has(SOUND) && { soundOff: true }),
    ...(project && !systems.has(MOODS) && { moodsOff: true }),
    ...(systems.has(FIGHTING) && { hasFights: true }),
  }
}

/** What the people of the project are called, for a dialogue that names one of them. */
export function peopleNames(project: GameProjectData | null | undefined): LocalizedText[] {
  const languages = textLanguages(project ?? null)
  return (project?.entityLibrary ?? []).filter(isPerson).map((person) => nameText(person, languages))
}

/** The project's tasks by what they say in its default language. */
export function taskChoices(tasks: readonly TaskData[], locale: string): RefOption[] {
  return tasks.map(({ id, title }) => ({ value: id, label: resolveText(title, locale, locale) }))
}

/** The picker's item list: each item by its name in the project's default language, and with its picture as in the bag. */
export function itemChoices(
  data: Pick<GameProjectData, 'items' | 'languages' | 'entityLibrary'> | undefined,
): ItemOption[] {
  const locale = effectiveLanguages(data?.languages).default
  return (data?.items ?? []).map((item) => {
    const picture = itemPicture(item, data?.entityLibrary)
    const slot = gearSlot(item)
    const drawnFor = item.look?.sheets?.map(({ figure }) => figure)
    return {
      value: item.id,
      label: resolveText(item.name, locale, locale),
      ...(picture && { picture }),
      ...(item.kind === 'key' && { isKey: true as const }),
      ...(isWeapon(item) && { isWeapon: true as const }),
      ...(slot && { slot }),
      ...(drawnFor?.length && { drawnFor }),
    }
  })
}
