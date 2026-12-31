import type { EventEmitter, Graphic, System } from 'excalibur'
import type { ComponentSpec, ComponentSpecRegistry } from '../entity/component-spec.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import type {
  CharacterDefinition,
  ActionData,
  ComponentData,
  EntityDefinition,
  EntityState,
  FlagData,
  ItemDefinition,
  MapData,
  ProjectLanguages,
  RoutineDefinition,
  SoundEntry,
  SpriteDataSet,
  TaskData,
  UiHud,
} from '../types/data/index.ts'
import type { TileCoord } from '../services/actor-tile.ts'
import type { FindPlacement } from '../services/friend-home.ts'
import type { HeroFigure } from '../services/player-character.ts'
import type { SaveHost } from '../services/save-store.ts'
import type { AudioPlayer } from '../services/audio-service.ts'
import type { ConditionLeaf } from '../types/data/Condition.ts'
import type { CreditEntry } from '../types/data/CreditEntry.ts'
import type { SpriteRef } from '../types/MenuPage.ts'
import type { EngineEventMap } from '../types/engine-events.ts'
import type { HudSlotSpec } from './hud-slot-spec.ts'
import type { TouchButtonSpec } from '../services/touch-layout.ts'

/**
 * Game systems — the switchable bundles a project is built out of.
 *
 * An ECS `System` is engine plumbing; a **game system** is the thing a
 * user turns on: a name, a sentence, the components it owns, the editor
 * templates it offers and the ECS systems it contributes at runtime. The
 * two never blur, which is why this type exists next to Excalibur's.
 *
 * See `docs/concepts/game-systems.md` for the model, the ownership rule
 * and the dormant-vs-unknown distinction.
 */

/**
 * Capabilities a game system may `provide`. Pinned: a new one is a decision
 * (it makes every provider of it mutually exclusive), so it is added here
 * and in `registry.spec.ts`, never by a spec on its own.
 */
export const GAME_SYSTEM_CAPABILITIES = ['combat'] as const

/** The pages a pause can lead to. `MenuSystem` builds them; a game system says that it has something to show there. `sound` is a part of the options, `purse` a line in the bag while several play. */
export type PausePage = 'bag' | 'purse' | 'team' | 'tasks' | 'sound'

/** How a game system presents itself in the editor. */
export interface GameSystemEditorMeta {
  /** Display label (a gettext msgid; the widget translates it). */
  label: string
  /** The one sentence a nine-year-old reads instead of the label. */
  kidLabel: string
  /** Symbolic icon name for the row prefix. */
  icon: string
  /**
   * `true` = always on, no switch rendered. Base systems are the floor
   * every project stands on; everything else is opt-in per project.
   */
  base?: boolean
  /** Not finished: the editor offers no switch for it. A project that has it on runs it all the same, and can switch it off. */
  isNotOffered?: boolean
}

/**
 * What a game system's `runtime` factory gets. Deliberately the same
 * arguments `MapScene` already hands its own systems, so contributing a
 * system is a registration rather than a plumbing exercise.
 */
export interface GameSystemRuntimeContext {
  readonly events: EventEmitter<EngineEventMap>
  readonly mapResource: MapResource
  readonly entityLibrary: readonly EntityDefinition[]
  /**
   * The project's effective component registry — the same one the spawn
   * pipeline is handed. A system that spawns entities of its own at
   * runtime (a dropped item, a respawned enemy) must build them through
   * this and not through `BUILT_IN_COMPONENT_SPECS`, or a switched-off
   * system's components would come back to life on a respawn while
   * staying dormant everywhere else.
   */
  readonly componentRegistry: ComponentSpecRegistry
  /** The project's per-system settings (`GameProjectData.gameSystems[id].config`). */
  readonly config: Readonly<Record<string, unknown>>
  /** The project's named flags; a playthrough starts from their `initial`. */
  readonly flags?: readonly FlagData[]
  /** The project's declared items (`GameProjectData.items`); absent = none. */
  readonly items?: readonly ItemDefinition[]
  /** The project's routines (`GameProjectData.routines`); absent = none. */
  readonly routines?: readonly RoutineDefinition[]
  /** What there is to do (`GameProjectData.tasks`); absent = none. */
  readonly tasks?: readonly TaskData[]
  /** The project's sound bank (`GameProjectData.sounds`); absent = none. */
  readonly sounds?: readonly SoundEntry[]
  /** Who made the game (`GameProjectData.credits`); absent = nobody is named. */
  readonly credits?: readonly CreditEntry[]
  /** Plays bank entries; absent on a host with no sound, which keeps the `audio` system silent. */
  readonly audio?: AudioPlayer
  /** True when the person wants no animation; a music crossfade is then a cut, a camera move a jump. */
  readonly reducedMotion?: () => boolean
  /** The project's authored-text languages (absent = English only). */
  readonly languages?: ProjectLanguages
  /** The language of its plain strings; absent = the first one. */
  readonly plainTextLanguage?: string
  /** Language the running game shows text in; absent = project default. */
  readonly locale?: string
  /** The project's maps; absent = not known. */
  readonly mapIds?: readonly string[]
  /** A thing of any map that was loaded; absent = only this one is known. */
  readonly findPlacement?: FindPlacement
  /** Where one comes in from the maps that were loaded, the likeliest first (`waysInto`). */
  readonly doorsHere?: () => readonly TileCoord[]
  /**
   * The key the local player's half of the save record is filed under
   * (`players[id]`) — a stable per-installation id from the host, never
   * a peer id. See `docs/concepts/save-record.md`.
   */
  readonly localPlayerId: string
  /** Whose heroes come in with this map, see `MapSceneOptions.brings`. */
  readonly brings?: readonly string[]
  /** Where this game is saved; absent = it cannot be. */
  readonly saves?: SaveHost
  /** The resolved player definition, when the project names one. */
  readonly playerCharacter?: CharacterDefinition
  /** The player's sprite set, when it resolved. */
  readonly playerSpriteSet?: SpriteSetResource
  /** The figures the project names for the players after the first (`GameProjectData.moreHeroes`); absent or `null` = like the first. */
  readonly moreFigures?: readonly (HeroFigure | null)[]
  /** A picture of any sheet of the project, not only of those of the map; a new one each time. */
  readonly sprite?: (ref: SpriteRef) => Graphic | undefined
  /** Any picture sheet of the project, not only one of the map; nothing while it is not loaded. */
  readonly sheet?: (spriteSetId: string) => SpriteSetResource | undefined
  /** What every enabled system declares in {@link GameSystemSpec.hud}; absent = nothing to show. */
  readonly hudSlots?: readonly HudSlotSpec[]
  /** What every enabled system declares in {@link GameSystemSpec.touchButtons}. */
  readonly touchButtons?: readonly TouchButtonSpec[]
  /** What every enabled system declares in {@link GameSystemSpec.pausePages}. */
  readonly pausePages?: readonly PausePage[]
  /** The project's `ui.hud` as it is now. Asked for, because an edit during a run counts at once. */
  readonly hud?: () => UiHud | undefined
}

/**
 * An editor **template** — a named starting point for a new entity
 * definition: a label, an icon, and the component set it seeds.
 * Templates are the friendly "what kind of thing is this" front door to
 * the component model (database-style UX). They are an EDITOR
 * concern only — the persisted entity is just `components[]` +
 * `editorData.template` (the stamp recording which template seeded it).
 *
 * Declared here rather than in the editor because a game system ships
 * templates of its own, and the ownership guard checks that a template
 * only seeds components its system can actually render.
 */
export interface EntityTemplate {
  /** Stable id, stamped into `editorData.template`. */
  id: string
  /** Display label in the "New object" chooser. */
  label: string
  /** Symbolic icon for the chooser row. */
  icon: string
  /** One-line description for the chooser row subtitle. */
  description: string
  /**
   * The Library › Things group a fresh entity lands in, stamped into
   * `editorData.category`. Absent = the uncategorised "Objects" group.
   */
  category?: string
  /** The component set a fresh entity of this template starts with. */
  components: ComponentData[]
  /**
   * Conditional states a fresh entity of this template starts with (a chest
   * that looks open once its flag is set). Copied onto the definition.
   */
  states?: EntityState[]
  /**
   * Flags the template's actions and states name. The editor adds any that
   * the project does not have yet when it seeds an entity, so a fresh chest
   * works without a trip to Game › What it remembers.
   */
  flags?: FlagData[]
  /**
   * Offered in Full view only. The chooser hides it in Simple view — a
   * template that starts empty ("add components yourself") is the
   * expert's front door, not a child's.
   */
  fullViewOnly?: boolean
}

/**
 * What in a project is there for one game system, apart from its own
 * components: with the system off, it does nothing. `gameSystemUses` reads it
 * for Game › Rules, the question before switching off and the Checkup.
 */
export interface GameSystemReads {
  /** Its actions. Every action type belongs to exactly one system (`registry.spec.ts`). */
  readonly actions?: readonly ActionData['type'][]
  /** Whether a component, of whatever system, has something for this one. */
  readonly component?: (data: ComponentData) => boolean
  readonly task?: (task: TaskData) => boolean
  /** Whether a question, of a state, an "Only if" or a task, is about something of it. */
  readonly question?: (leaf: ConditionLeaf) => boolean
  /** Whether a map or an area of one has something for it. */
  readonly place?: (place: Pick<MapData, 'mood' | 'music'>) => boolean
  /** Whether a tile painted on a map has something for it. */
  readonly tile?: (sprite: Pick<SpriteDataSet, 'solid' | 'tileProperties'>) => boolean
  /**
   * What belongs to it too, but goes on in its own way while the system is off:
   * a person who follows the hero, water that is a wall then. Game › Rules counts
   * it; nothing stops, so nobody is asked or told to switch the system on.
   */
  readonly asWell?: Pick<GameSystemReads, 'component' | 'tile'>
}

/**
 * One switchable bundle of gameplay: components, settings, templates and
 * the ECS systems that make them do something.
 *
 * Deliberately absent for now, each because nothing would render or run
 * it yet: a `config` field list (needs the generated row builder the
 * inspector's is being extracted into), per-map `mapFields` (needs the
 * map Props surface), extra Excalibur `scenes` (needs `combat-turn`) and
 * `starter` packs (need a switchable system to seed for). Each is a registration away once its consumer exists — see
 * `docs/concepts/game-systems.md` § Reach. The per-project settings BAG
 * (`GameProjectData.gameSystems[id].config`) does exist and is plumbed
 * end to end, so a value written by a newer build round-trips and
 * reaches `runtime(ctx).config` untouched.
 */
export interface GameSystemSpec {
  /** Stable id — the wire + save key in `GameProjectData.gameSystems`. */
  id: string
  editor: GameSystemEditorMeta
  /**
   * Other game systems that must be on. Enabling this one auto-enables
   * them; switching one off while a dependent is on is refused. The
   * ownership guard checks the graph closes over registered ids and has
   * no cycle.
   */
  requires?: readonly string[]
  /**
   * The capability this system supplies (one of `GAME_SYSTEM_CAPABILITIES`).
   * Two enabled systems may not supply the same one: the later in registry
   * order opens off and the load reports it. For `'combat'` it also names a
   * boundary — nothing outside the provider imports its components, systems
   * or helpers (`scripts/check-combat-boundary.mjs`).
   */
  provides?: string
  /**
   * Components this system OWNS. Exactly one owner per component type —
   * the ownership guard fails the build on a duplicate or an orphan, so
   * `BUILT_IN_COMPONENT_SPECS` can be derived rather than hand-listed.
   */
  components: readonly ComponentSpec[]
  /**
   * What else in a project is there for it. Required, so a new system has to
   * say it: what is missing here is a use nobody is told of.
   */
  reads: GameSystemReads
  /** Editor templates the "New object" chooser offers while this system is on. */
  templates?: readonly EntityTemplate[]
  /**
   * What this system shows at the edge of the screen while it is on. It writes
   * the values with `setHudSlot`; `core`'s `HudSystem` draws them.
   */
  hud?: readonly HudSlotSpec[]
  /** The on-screen button this system gives a player without a keyboard; `core` draws it and reads it. */
  touchButtons?: readonly TouchButtonSpec[]
  /** The pages of the pause menu this system fills. A row leads there while there is something on it. */
  pausePages?: readonly PausePage[]
  /** ECS systems appended to `MapScene` (after the editor systems) while this system is on. */
  runtime: (ctx: GameSystemRuntimeContext) => RunSystem[]
}

/** The answers a {@link RunSystem} can give. */
export const SYSTEM_KINDS = ['shows', 'senses', 'decides'] as const

/** An ECS system of a run. */
export interface RunSystem extends System {
  /**
   * What it is there for when several devices play one run together, and
   * several maps of it at the same time.
   *
   * - `shows` runs wherever the map is played: it builds what follows from the
   *   save record, moves heroes, holds a text or a question open. It may draw as
   *   well, but the run would not go on without it.
   * - `senses` runs only where somebody sees the map: the eyes, ears and hands of
   *   whoever is at this device. It draws, plays sounds, says what is new, hears
   *   keys and fingers. A map without it plays on just the same.
   * - `decides` runs only where the run is led: it writes the save record, moves
   *   others, deals hits, runs lists of steps.
   *
   * One that decides too is still `shows` or `senses`, and asks `looksOn(scene)` before it decides.
   */
  readonly kind: (typeof SYSTEM_KINDS)[number]
}

/** What a scene is to those who play; both absent = it leads its run and is on the screen. */
export interface SceneRole {
  /** Another device leads the run. */
  readonly looksOn?: boolean
  /** Nobody at this device sees the map. */
  readonly isOutOfSight?: boolean
}

/** The ECS systems of `spec` for a scene with that role. */
export function systemsOf(
  spec: GameSystemSpec,
  ctx: GameSystemRuntimeContext,
  { looksOn = false, isOutOfSight = false }: SceneRole = {},
): RunSystem[] {
  return spec
    .runtime(ctx)
    .filter(({ kind }) => !(looksOn && kind === 'decides') && !(isOutOfSight && kind === 'senses'))
}

/**
 * Runtime guard used by the auto-discovery ownership test — mirrors
 * {@link isComponentSpec}. Shape only: the registration assertions live
 * in `game-systems/registry.spec.ts`.
 */
export function isGameSystemSpec(value: unknown): value is GameSystemSpec {
  if (value == null || typeof value !== 'object') return false
  const s = value as Record<string, unknown>
  return (
    typeof s.id === 'string' &&
    typeof s.runtime === 'function' &&
    Array.isArray(s.components) &&
    typeof s.editor === 'object' &&
    s.editor !== null
  )
}
