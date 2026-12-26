import { Logger } from 'excalibur'
import { migrateProjectDefinitions } from './migrate-definitions.ts'
import { migrateProjectDialogue } from './migrate-dialogue'
import { migrateProjectFlags } from './migrate-flags'
import { migrateProjectItems } from './migrate-items'
import { unknownActionsWarning } from '../types/data/action-list.ts'
import { validateEntityDefinition, validateEntityDefinitionDetailed } from '../entity/validate'
import { conflictingProviders, unknownGameSystemIds } from '../game-systems/registry'
import { titleWarnings } from '../services/title-config'
import { projectUiWarnings } from '../services/ui-skin'
import type { GameProjectData } from '../types'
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
  /** What keeps `def` out of the file, or `null` when it can be saved. An unfinished one can. */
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
   * Validates game project data structure
   */
  static validate(data: GameProjectData): boolean {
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
    // EntityDefinition with registered component types. Optional field:
    // missing / empty array is fine.
    if (data.entityLibrary !== undefined) {
      if (!Array.isArray(data.entityLibrary)) {
        throw new Error('Game project entityLibrary must be an array')
      }
      const seenIds = new Set<string>()
      data.entityLibrary.forEach((def, index) => {
        const error = GameProjectFormat.entityError(def)
        if (error) throw new Error(`Invalid entity definition at entityLibrary[${index}] ("${def?.id}"): ${error}`)
        if (seenIds.has(def.id)) {
          throw new Error(`Duplicate entity definition id "${def.id}" in entityLibrary`)
        }
        seenIds.add(def.id)
      })
    }

    if (data.credits !== undefined) {
      if (!Array.isArray(data.credits)) {
        throw new Error('Game project credits must be an array')
      }
      const seenCreditIds = new Set<string>()
      data.credits.forEach((entry, index) => {
        const error = creditEntryError(entry)
        if (error) throw new Error(`Invalid credit at credits[${index}]: ${error}`)
        if (seenCreditIds.has(entry.id)) throw new Error(`Duplicate credit id "${entry.id}" in credits`)
        seenCreditIds.add(entry.id)
      })
    }

    if (data.sounds !== undefined) {
      if (!Array.isArray(data.sounds)) {
        throw new Error('Game project sounds must be an array')
      }
      const seenSoundIds = new Set<string>()
      data.sounds.forEach((entry, index) => {
        const error = soundEntryError(entry)
        if (error) throw new Error(`Invalid sound at sounds[${index}]: ${error}`)
        if (seenSoundIds.has(entry.id)) throw new Error(`Duplicate sound id "${entry.id}" in sounds`)
        seenSoundIds.add(entry.id)
      })
    }

    if (data.flags !== undefined) {
      if (!Array.isArray(data.flags)) {
        throw new Error('Game project flags must be an array')
      }
      const seenFlagIds = new Set<string>()
      data.flags.forEach((flag, index) => {
        const error = flagError(flag)
        if (error) throw new Error(`Invalid flag at flags[${index}]: ${error}`)
        if (seenFlagIds.has(flag.id)) throw new Error(`Duplicate flag id "${flag.id}" in flags`)
        seenFlagIds.add(flag.id)
      })
    }

    if (data.items !== undefined) {
      if (!Array.isArray(data.items)) {
        throw new Error('Game project items must be an array')
      }
      const seenItemIds = new Set<string>()
      data.items.forEach((item, index) => {
        const error = itemError(item)
        if (error) throw new Error(`Invalid item at items[${index}]: ${error}`)
        if (seenItemIds.has(item.id)) throw new Error(`Duplicate item id "${item.id}" in items`)
        seenItemIds.add(item.id)
      })
    }

    if (data.routines !== undefined) {
      if (!Array.isArray(data.routines)) {
        throw new Error('Game project routines must be an array')
      }
      const seenRoutineIds = new Set<string>()
      data.routines.forEach((routine, index) => {
        const error = routineError(routine)
        if (error) throw new Error(`Invalid routine at routines[${index}]: ${error}`)
        if (seenRoutineIds.has(routine.id)) throw new Error(`Duplicate routine id "${routine.id}" in routines`)
        seenRoutineIds.add(routine.id)
      })
    }

    if (data.tasks !== undefined) {
      if (!Array.isArray(data.tasks)) {
        throw new Error('Game project tasks must be an array')
      }
      const seenTaskIds = new Set<string>()
      data.tasks.forEach((task, index) => {
        const error = taskError(task)
        if (error) throw new Error(`Invalid task at tasks[${index}]: ${error}`)
        if (seenTaskIds.has(task.id)) throw new Error(`Duplicate task id "${task.id}" in tasks`)
        seenTaskIds.add(task.id)
      })
    }

    if (data.languages !== undefined) {
      const error = languagesError(data.languages)
      if (error) throw new Error(`Invalid game project languages: ${error}`)
    }
    if (data.plainTextLanguage !== undefined && !isLocaleCode(data.plainTextLanguage)) {
      throw new Error(`Invalid game project plainTextLanguage: "${String(data.plainTextLanguage)}"`)
    }

    GameProjectFormat.reportUnlistedLocales(data)
    GameProjectFormat.reportItemWarnings(data)
    GameProjectFormat.reportNewerActions(data)
    GameProjectFormat.reportUnknownGameSystems(data)
    GameProjectFormat.reportConflictingProviders(data)
    GameProjectFormat.reportUiWarnings(data)
    GameProjectFormat.reportTitleWarnings(data)

    return true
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

  /** Reported, never rejected: an action or a choice of a newer version stays where it is, without effect. */
  private static reportNewerActions(data: GameProjectData): void {
    const warnings = (data.entityLibrary ?? []).flatMap((def) => validateEntityDefinitionDetailed(def).warnings)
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
   * Serializes game project data to JSON string
   */
  static serialize(data: GameProjectData): string {
    GameProjectFormat.validate(data)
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
    GameProjectFormat.validate(data)
    return data
  }

  private static parse(json: string): GameProjectData {
    const data = migrateProjectDefinitions(JSON.parse(json) as GameProjectData)
    return migrateProjectItems(migrateProjectFlags(migrateProjectDialogue(data)))
  }
}
