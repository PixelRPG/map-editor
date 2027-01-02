import { Logger } from 'excalibur'
import { migrateProjectDefinitions } from './migrate-definitions.ts'
import { migrateProjectDialogue } from './migrate-dialogue'
import { migrateProjectFlags } from './migrate-flags'
import { migrateProjectItems } from './migrate-items'
import { unknownActionsWarning } from '../types/data/action-list.ts'
import { isOfNewerMaker, validateEntityDefinition, validateEntityDefinitionDetailed } from '../entity/validate'
import { conflictingProviders, unknownGameSystemIds } from '../game-systems/registry'
import { titleWarnings } from '../services/title-config'
import { projectUiWarnings } from '../services/ui-skin'
import type { EntityDefinition, GameProjectData } from '../types'
import {
  creditEntryError,
  flagError,
  isEntityDefinition,
  itemError,
  itemWarning,
  isLocaleCode,
  languagesError,
  routineError,
  taskError,
  soundEntryError,
} from '../types/data/index'
import { unlistedLocalesOf } from './project-texts'
import { setUnreadAside, unreadEntriesOf, withUnreadEntries } from './unread-entries'
import type { MapData } from '../types/data/index'

// biome-ignore lint/complexity/noStaticOnlyClass: Used as a namespace for cohesive serializer/validator functions; conversion would break barrelsby's `export *` re-export pattern.
export class GameProjectFormat {
  /**
   * What is wrong with `def`, or `null` when it can be saved. An unfinished one can, and so can one
   * that is only {@link isOfNewerMaker}, which is an error all the same: nobody makes one here.
   */
  static entityError(def: unknown): string | null {
    if (!isEntityDefinition(def)) return 'not an entity definition'
    try {
      return validateEntityDefinition(def)[0] ?? null
    } catch (error) {
      // From a peer anything can come, also what makes a check stumble.
      return `cannot be checked: ${String(error)}`
    }
  }

  /**
   * Validates game project data structure. Strict, for the games we ship and for checks: a component
   * nobody has registered is a typo there, and not the work of a newer maker.
   */
  static validate(data: GameProjectData): boolean {
    GameProjectFormat.check(data, GameProjectFormat.entityError)
    GameProjectFormat.report(data)
    return true
  }

  /** What is wrong with `def` in a game somebody builds: an entity of a newer maker stays in it. */
  private static ownError(def: unknown): string | null {
    return isOfNewerMaker(def) ? null : GameProjectFormat.entityError(def)
  }

  private static check(data: GameProjectData, entityError: (def: EntityDefinition) => string | null): void {
    if (!data.version) {
      throw new Error('Game project version is required')
    }
    if (!data.id) {
      throw new Error('Game project id is required')
    }
    if (!data.name) {
      throw new Error('Game project name is required')
    }
    if (!data.startup?.initialMapId) {
      throw new Error('Game project startup configuration is required')
    }
    if (!Array.isArray(data.maps) || data.maps.length === 0) {
      throw new Error('Game project must have at least one map')
    }
    if (!Array.isArray(data.spriteSets)) {
      throw new Error('Game project spriteSets must be an array')
    }

    // Ensure all map references have the required properties
    data.maps.forEach((map) => {
      if (!map.id || !map.path || map.type !== 'map') {
        throw new Error('Invalid map reference')
      }
    })

    // Ensure all sprite set references have the required properties
    data.spriteSets.forEach((spriteSet) => {
      if (!spriteSet.id || !spriteSet.path || spriteSet.type !== 'spriteset') {
        throw new Error('Invalid sprite set reference')
      }
    })

    // Ensure map categories have required properties
    if (data.mapCategories) {
      data.mapCategories.forEach((category) => {
        if (!category.id || !category.name) {
          throw new Error('Map categories must have id and name')
        }
      })
    }

    // Validate that initialMapId exists in maps
    const initialMapExists = data.maps.some((map) => map.id === data.startup.initialMapId)
    if (!initialMapExists) {
      throw new Error(`Initial map with id '${data.startup.initialMapId}' not found in maps`)
    }

    // Validate the entity library — every entry must be a well-formed
    // EntityDefinition. Optional field: missing / empty array is fine.
    if (data.entityLibrary !== undefined) {
      if (!Array.isArray(data.entityLibrary)) {
        throw new Error('Game project entityLibrary must be an array')
      }
      const seenIds = new Set<string>()
      data.entityLibrary.forEach((def, index) => {
        const error = entityError(def)
        if (error) throw new Error(`Invalid entity definition at entityLibrary[${index}] ("${def?.id}"): ${error}`)
        if (seenIds.has(def.id)) {
          throw new Error(`Duplicate entity definition id "${def.id}" in entityLibrary`)
        }
        seenIds.add(def.id)
      })
    }

    checkEntries('credits', 'credit', data.credits, creditEntryError)
    checkEntries('sounds', 'sound', data.sounds, soundEntryError)
    checkEntries('flags', 'flag', data.flags, flagError)
    checkEntries('items', 'item', data.items, itemError)
    checkEntries('routines', 'routine', data.routines, routineError)
    checkEntries('tasks', 'task', data.tasks, taskError)

    if (data.languages !== undefined) {
      const error = languagesError(data.languages)
      if (error) throw new Error(`Invalid game project languages: ${error}`)
    }
    if (data.plainTextLanguage !== undefined && !isLocaleCode(data.plainTextLanguage)) {
      throw new Error(`Invalid game project plainTextLanguage: "${String(data.plainTextLanguage)}"`)
    }
  }

  /** Say what opens with less than is in the file. */
  private static report(data: GameProjectData): void {
    GameProjectFormat.reportUnlistedLocales(data)
    GameProjectFormat.reportItemWarnings(data)
    GameProjectFormat.reportNewerActions(data)
    GameProjectFormat.reportUnknownGameSystems(data)
    GameProjectFormat.reportConflictingProviders(data)
    GameProjectFormat.reportUiWarnings(data)
    GameProjectFormat.reportTitleWarnings(data)
  }

  /**
   * Locales spelled out in the project's authored text that its
   * `languages` does not list. Sorted, unique. Maps are optional: the
   * project file alone covers the entity library; with the maps it also
   * covers placements (see `project-texts.ts`).
   */
  static unlistedLocales(data: GameProjectData, maps: readonly MapData[] = []): string[] {
    return unlistedLocalesOf(data, maps)
  }

  /** Reported, never rejected: an item that carries what its kind does not read stays in the project, inert. */
  private static reportItemWarnings(data: GameProjectData): void {
    for (const item of data.items ?? []) {
      const warning = itemWarning(item)
      if (warning) Logger.getInstance().warn(`[GameProjectFormat] item ${warning}`)
    }
  }

  /** Reported, never rejected: a component, an action or a choice of a newer version stays where it is, without effect. */
  private static reportNewerActions(data: GameProjectData): void {
    const warnings = (data.entityLibrary ?? []).flatMap((def) => {
      const { warnings, unknown } = validateEntityDefinitionDetailed(def)
      return [
        ...warnings,
        ...unknown.map((type) => `Entity "${def.id}" has "${type}", which this version does not know`),
      ]
    })
    const lists = [
      ...(data.items ?? []).map(({ id, use }) => ({ of: `item "${id}"`, actions: use?.actions })),
      ...(data.routines ?? []).map(({ id, actions }) => ({ of: `routine "${id}"`, actions })),
    ]
    for (const { of, actions } of lists) {
      const warning = unknownActionsWarning(actions)
      if (warning) warnings.push(`${of}: ${warning}`)
    }
    for (const warning of warnings) Logger.getInstance().warn(`[GameProjectFormat] ${warning}`)
  }

  /** Reported, never rejected: `resolveUiSkin` draws the default for whatever is not usable. */
  private static reportUiWarnings(data: GameProjectData): void {
    for (const warning of projectUiWarnings(data.ui)) {
      Logger.getInstance().warn(`[GameProjectFormat] ui: ${warning}`)
    }
  }

  /** Reported, never rejected: `resolveTitle` takes whatever is not usable for absent. */
  private static reportTitleWarnings(data: GameProjectData): void {
    for (const warning of titleWarnings(data.startup.title)) {
      Logger.getInstance().warn(`[GameProjectFormat] startup: ${warning}`)
    }
  }

  /** Reported, never rejected: the text still resolves through the default-language fallback. */
  private static reportUnlistedLocales(data: GameProjectData): void {
    const unlisted = GameProjectFormat.unlistedLocales(data)
    if (unlisted.length === 0) return
    Logger.getInstance().warn(
      `[GameProjectFormat] game text uses locale(s) ${unlisted.map((c) => `"${c}"`).join(', ')} ` +
        "that the project's languages do not list — add them to languages.others.",
    )
  }

  /**
   * A project naming a game system this build does not have is REPORTED,
   * never rejected: a template downloaded from a newer editor must still
   * open, with that system's components dormant. Rejecting it here would
   * make forward compatibility a broken file; ignoring it silently would
   * make a typo indistinguishable from a newer feature.
   */
  private static reportUnknownGameSystems(data: GameProjectData): void {
    const unknown = unknownGameSystemIds(data)
    if (unknown.length === 0) return
    Logger.getInstance().warn(
      `[GameProjectFormat] project enables unknown game system(s) ${unknown.map((id) => `"${id}"`).join(', ')} — ` +
        'this editor does not have them installed. The project opens; their components stay dormant.',
    )
  }

  /** Two enabled systems providing one capability: the later opens off, and the load says so. */
  private static reportConflictingProviders(data: GameProjectData): void {
    for (const { capability, kept, dropped } of conflictingProviders(data)) {
      Logger.getInstance().warn(
        `[GameProjectFormat] game systems "${kept}" and "${dropped}" both provide "${capability}" — ` +
          `"${dropped}" stays off; the project opens with "${kept}".`,
      )
    }
  }

  /**
   * Serializes game project data to JSON string. `known` is what the caller found out about entities of it already,
   * `null` for one that can be saved: each edit writes the whole game, and checking them is most of the work. What
   * opens with less is not said again here, as {@link open} did.
   */
  static serialize(data: GameProjectData, known: ReadonlyMap<EntityDefinition, string | null> = new Map()): string {
    GameProjectFormat.check(data, (def) => {
      const error = known.get(def)
      return error === undefined ? GameProjectFormat.ownError(def) : error
    })
    return JSON.stringify(withUnreadEntries(data), null, 2)
  }

  /**
   * Deserializes JSON string to game project data
   */
  static deserialize(json: string): GameProjectData {
    const data = GameProjectFormat.parse(json)
    GameProjectFormat.validate(data)
    return data
  }

  /**
   * Like {@link deserialize}, to open a game: an entry of a list that does not
   * read is put aside and said, instead of keeping the whole game shut.
   * {@link serialize} writes it back where it was.
   */
  static open(json: string): GameProjectData {
    const data = GameProjectFormat.parse(json)
    setUnreadAside(data)
    for (const { list, index, error } of unreadEntriesOf(data)) {
      Logger.getInstance().error(`[GameProjectFormat] ${list}[${index}] is left out: ${error}`)
    }
    GameProjectFormat.check(data, GameProjectFormat.ownError)
    GameProjectFormat.report(data)
    return data
  }

  private static parse(json: string): GameProjectData {
    const data = migrateProjectDefinitions(JSON.parse(json) as GameProjectData)
    return migrateProjectItems(migrateProjectFlags(migrateProjectDialogue(data)))
  }
}

/** Refuse a `list` of the project that is none, or in which an entry cannot be read or has the id of another. It may be absent. */
function checkEntries<T extends { readonly id: string }>(
  list: string,
  what: string,
  entries: readonly T[] | undefined,
  errorOf: (entry: T) => string | null,
): void {
  if (entries === undefined) return
  if (!Array.isArray(entries)) throw new Error(`Game project ${list} must be an array`)
  const seen = new Set<string>()
  entries.forEach((entry: T, index) => {
    const error = errorOf(entry)
    if (error) throw new Error(`Invalid ${what} at ${list}[${index}]: ${error}`)
    if (seen.has(entry.id)) throw new Error(`Duplicate ${what} id "${entry.id}" in ${list}`)
    seen.add(entry.id)
  })
}
