import type { GameStartupConfig } from '../GameStartupConfig'
import type { MapCategory } from '../MapCategory'
import type { MapReference, SpriteSetReference } from '../reference/index'
import type {
  CreditEntry,
  EntityDefinition,
  FlagData,
  GameProjectEditorMetadata,
  ItemDefinition,
  RoutineDefinition,
  ProjectLanguages,
  ProjectUi,
  Properties,
  SoundEntry,
  TaskData,
} from './index'

/**
 * Represents a complete game project containing maps and sprite sets
 */
export interface GameProjectData {
  /**
   * Format version for compatibility
   */
  version: string

  /**
   * Unique identifier for the game project
   */
  id: string

  /**
   * Display name of the game project
   */
  name: string

  /**
   * Configuration for game startup
   */
  startup: GameStartupConfig

  /**
   * Maps included in the project
   * Only references to external map files are supported
   */
  maps: MapReference[]

  /**
   * Optional map categories for organization
   */
  mapCategories?: MapCategory[]

  /**
   * Sprite sets included in the project
   * Only references to external sprite set files are supported
   */
  spriteSets: SpriteSetReference[]

  /**
   * Optional game-wide properties. The maker also keeps here what is meant to be
   * unused (`meantSo.<kind>.<id>`), one key each, so that two people can say so at once,
   * and that the credits have named an AI once (`credited.drawn-with-ai`): who deletes that line is not given it again.
   */
  properties?: Properties

  /**
   * Projectwide library of reusable {@link EntityDefinition}s — NPCs,
   * items, teleports, spawn points, characters, custom entities, each an
   * explicit list of components. Map-level `objectPlacements[]` reference
   * these via `defId`.
   *
   * See `docs/concepts/entity-and-appearance-model.md`.
   */
  entityLibrary?: EntityDefinition[]

  /**
   * Id of the {@link EntityDefinition} in {@link entityLibrary} that is
   * the player. `PlayerSystem` resolves it (via the maker's view-model
   * mapping) and spawns it at the map's player spawn-point. The cast
   * "is this the player?" toggle writes this single field — the one-of-N
   * player invariant is structural, not enforced.
   *
   * Optional — a project without one falls back to a procedural
   * placeholder hero in playtest. Characters themselves are
   * `entityLibrary` entries tagged `editorData.template === 'character'`.
   */
  playerActorId?: string

  /**
   * Who the others are when several play: ids of {@link EntityDefinition}s in
   * {@link entityLibrary}, the second player's first. A player it names nobody
   * for (`''`, or the list is shorter) looks like {@link playerActorId}, and so
   * does one whose definition is gone. Their id stays: the others keep their
   * places, and they are back with it.
   *
   * Absent = everybody looks the same. An app from before it keeps the key and
   * has one hero as ever.
   */
  moreHeroes?: string[]

  /**
   * Which optional {@link GameSystemSpec}s this project has switched on,
   * keyed by stable system id, plus their per-project settings.
   *
   * Absent — or an absent entry — means "base systems only": a project
   * written before a system existed opens with it off rather than
   * silently gaining it. `enabled: false` is DORMANT, not deleted: every
   * component that system owns stays in the file, stays editable and
   * stops running. An id this build does not know is reported at load
   * and the project still opens, so a template from a newer editor is
   * never a dead file.
   *
   * See `docs/concepts/game-systems.md`. Edits ride the
   * `__project/systems.set` op through the maker's `ProjectStore`.
   */
  gameSystems?: Record<string, { enabled: boolean; config?: Record<string, unknown> }>

  /**
   * Who made what the game is built from, shown in the editor and (later)
   * the in-game credits scene. Absent = empty list, so older projects open
   * unchanged. Validation rejects an unknown `role`, a duplicate `id` and a
   * `url` that is not http(s). Edits ride `__project/credits.set`.
   */
  credits?: CreditEntry[]

  /**
   * The project's sound bank: every sound the game can play, by stable
   * `id`. Absent = empty, so older projects open unchanged. Validation
   * rejects a duplicate `id`, an unknown `kind`, a `path` outside the
   * project directory and a `url` that is not http(s). Edits ride
   * `__project/sounds.set`.
   */
  sounds?: SoundEntry[]

  /**
   * The things the game remembers (a key found, coins counted), by stable
   * id. `set-flag` actions and `EntityState.when` conditions name a flag
   * by its `id`; the runtime starts each playthrough from `initial`.
   * Absent = none, so older projects open unchanged (a pure migration
   * fills the list from the names they used). Edits ride
   * `__project/flag.upsert` / `__project/flag.remove`.
   */
  flags?: FlagData[]

  /**
   * The kinds of item the game knows, by stable id. `give-item` actions,
   * `item` components, a hostile's `dropItemId` and `has-item` conditions
   * name an item by its `id`. Absent = none, so older projects open
   * unchanged (a pure migration fills the list from the ids they used).
   * Edits ride `__project/item.upsert` / `__project/item.remove`.
   */
  items?: ItemDefinition[]

  /**
   * Named action lists, by stable id, kept once so several places can
   * share one. Absent = none, so older projects open unchanged. Edits
   * ride `__project/routine.upsert` / `__project/routine.remove`.
   */
  routines?: RoutineDefinition[]

  /**
   * What there is to do in the game, in the order the player reads it.
   * Absent = nothing, so older projects open unchanged. How a task stands is
   * no data: it follows from flags and bag (`services/task-list.ts`). Edits
   * ride `__project/task.upsert` / `__project/task.remove`.
   */
  tasks?: TaskData[]

  /**
   * The languages the game's own text is written in (see
   * {@link LocalizedText}). Absent = `{ default: 'en', others: [] }`, so
   * older projects open unchanged. Edits ride `__project/languages.set`.
   */
  languages?: ProjectLanguages

  /**
   * The language of every plain-string {@link LocalizedText}. Absent = the
   * default one. Written once, when another language first becomes the
   * default, and kept from then on, so old words keep their language. Not a
   * key of `languages`: an older version rebuilds that block when somebody
   * edits it, and would drop it. Rides `__project/languages.set`; read it
   * through `textLanguages`.
   */
  plainTextLanguage?: string

  /**
   * How the running game presents itself. Absent = the defaults, so older
   * projects open unchanged. Bad data is reported at load and drawn with the
   * defaults, never rejected. Edits ride `__project/ui.set`, one section at
   * a time.
   */
  ui?: ProjectUi

  /**
   * Optional editor-specific data
   */
  editorData?: GameProjectEditorMetadata
}
