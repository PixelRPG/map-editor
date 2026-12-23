import { Actor, type EventEmitter, Logger, Scene } from 'excalibur'
import {
  EditorModeComponent,
  GameSaveStateComponent,
  heldViewOf,
  initialSaveRecord,
  LOCAL_PLAYER_ID,
  PlacementIdComponent,
} from '../components/index.ts'
import type { GameSaveRecord } from '../components/game-save-state.component.ts'
import type { ComponentSpecRegistry } from '../entity/component-spec.ts'
import { resolvePlacementDefinition } from '../entity/data-access.ts'
import { BUILT_IN_COMPONENT_SPECS } from '../entity/registry.ts'
import { applyPlacementGraphic } from '../entity/placement-graphic.ts'
import { buildPlacementEntity } from '../entity/spawn-placement.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { SpriteSetResource } from '../resource/SpriteSetResource.ts'
import { areObjectsVisible } from '../services/editor-view.ts'
import { setCollisionActive } from '../services/collision-mode.ts'
import { isRuntimeModeActive } from '../services/runtime-mode.ts'
import type { AudioPlayer } from '../services/audio-service.ts'
import type { GameSystemSpec } from '../game-systems/game-system-spec.ts'
import {
  AudioSystem,
  CameraControlSystem,
  EventActionSystem,
  ObjectSpawnSystem,
  PointerGestureSystem,
  RouteOverlaySystem,
  SelectionHighlightSystem,
  SkipControlSystem,
  TileEditorSystem,
} from '../systems/index.ts'
import type {
  CharacterDefinition,
  EngineEventMap,
  EntityDefinition,
  FlagData,
  ItemDefinition,
  ProjectLanguages,
  RoutineDefinition,
  SoundEntry,
} from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'

/**
 * Everything a scene needs beyond its map + event bus. An options bag
 * rather than positional arguments because the game-system list and its
 * per-system config would otherwise push the constructor to seven
 * parameters.
 */
export interface MapSceneOptions {
  /** Project entity library — resolves `defId` placements at spawn time. */
  entityLibrary?: readonly EntityDefinition[]
  /** The project's authored-text languages (`GameProjectData.languages`). */
  languages?: ProjectLanguages
  /** The project's named flags (`GameProjectData.flags`); a playthrough starts from their `initial`. */
  flags?: readonly FlagData[]
  /** The project's declared items (`GameProjectData.items`); a bag refuses any other id. */
  items?: readonly ItemDefinition[]
  /** The project's routines as they stand now; read when an action run starts, so an edit reaches the next one. */
  routines?: () => readonly RoutineDefinition[]
  /**
   * The playthrough's save record. Absent = a fresh one from the flags'
   * `initial` values. A map switch passes the old scene's record so the
   * playthrough is one memory across rooms; only `Engine.clearSaveState()`
   * starts over.
   */
  saveRecord?: GameSaveRecord
  /** Language the game shows text in; absent = project default (seam for the language picker). */
  locale?: string
  /**
   * The key the local player's half of the save record is filed under
   * (`players[id]`). Supplied by the host; absent falls back to
   * `LOCAL_PLAYER_ID`. Never a peer id — see
   * `docs/concepts/save-record.md`.
   */
  localPlayerId?: string
  /** The resolved player definition, when the project names one. */
  playerCharacter?: CharacterDefinition
  /** The player's sprite set, when it resolved. */
  playerSpriteSet?: SpriteSetResource
  /**
   * The game systems this project runs — normally
   * `effectiveGameSystems(projectData)`. Each contributes its ECS
   * systems after the editor's own. Defaults to none, which yields a
   * scene you can edit but not play: the caller that has the project
   * decides what is switched on.
   */
  gameSystems?: readonly GameSystemSpec[]
  /** The project's sound bank, for the `audio` system. */
  sounds?: readonly SoundEntry[]
  /** Plays bank entries; the host's `AudioService`, absent = no sound. */
  audio?: AudioPlayer
  /** True when the person wants no animation. */
  reducedMotion?: () => boolean
  /** Per-system settings (`GameProjectData.gameSystems[id].config`). */
  gameSystemConfig?: Readonly<Record<string, Record<string, unknown>>>
  /**
   * The components this project may build — normally
   * `effectiveComponentRegistry(projectData)`. Used by the spawn paths
   * so a component whose game system is off stays dormant rather than
   * being instantiated. Defaults to every built-in.
   */
  componentRegistry?: ComponentSpecRegistry
}

/**
 * Per-map scene. Composes two layers of ECS systems:
 *
 * 1. The **editor's own** — pointer gestures, camera, the tile editor,
 *    selection highlighting and placement spawning. Always present,
 *    whatever the project switched on: they are how the editor works,
 *    not rules of the game.
 * 2. The **game systems'** — each effective {@link GameSystemSpec}
 *    contributes its ECS systems through `runtime(ctx)`, in registry
 *    order, appended after the editor's. That is the seam a new game
 *    system plugs into: a registration, not an edit here.
 *
 * Spawn-system order matters: `ObjectSpawnSystem` is in layer 1 and
 * therefore runs before `PlayerSystem` (layer 2), so the spawn-point
 * entity exists in the world before the player queries for it.
 *
 * Session-state: each scene gets its own session-singleton entity
 * via `SessionState.ensure(this)` plus an `EditorModeComponent`
 * marker by default. The maker toggles `EditorModeComponent` ↔
 * `RuntimeModeComponent` via `Engine.setRuntimeMode()` to switch
 * between edit and playtest. See `docs/concepts/runtime-modes.md`,
 * `docs/concepts/editor-architecture.md` and
 * `docs/concepts/game-systems.md`.
 */
export class MapScene extends Scene {
  private logger = Logger.getInstance()

  /** Project entity library — used to resolve `defId` placements at spawn time. */
  public readonly entityLibrary: readonly EntityDefinition[]
  public readonly flags: readonly FlagData[]
  /** The project's declared items; the Game memory panel's bag writes check against them. */
  public readonly items: readonly ItemDefinition[]

  /** The components this scene may build — see {@link MapSceneOptions.componentRegistry}. */
  public readonly componentRegistry: ComponentSpecRegistry

  constructor(
    public readonly mapResource: MapResource,
    events: EventEmitter<EngineEventMap>,
    options: MapSceneOptions = {},
  ) {
    super()
    this.entityLibrary = options.entityLibrary ?? []
    this.flags = options.flags ?? []
    this.items = options.items ?? []
    this.componentRegistry = options.componentRegistry ?? BUILT_IN_COMPONENT_SPECS
    // PointerGestureSystem must run before any consumer subscribes
    // to its events — it owns the raw `pointer.on('down/move/up')`
    // listeners that drive `POINTER_TAP` / `POINTER_DRAG_*`. Add
    // first so its `onInitialize` registers the producers ahead of the
    // tile-editor / camera consumers.
    this.world.add(new PointerGestureSystem(events))
    this.world.add(new CameraControlSystem(events, mapResource, options.reducedMotion))
    this.world.add(new TileEditorSystem(events))
    this.world.add(new SelectionHighlightSystem())
    this.world.add(new RouteOverlaySystem(mapResource, events))
    this.world.add(new ObjectSpawnSystem(mapResource, this.entityLibrary, this.componentRegistry))

    for (const spec of options.gameSystems ?? []) {
      const ctx = {
        events,
        mapResource,
        entityLibrary: this.entityLibrary,
        config: options.gameSystemConfig?.[spec.id] ?? {},
        sounds: options.sounds,
        audio: options.audio,
        reducedMotion: options.reducedMotion,
        componentRegistry: this.componentRegistry,
        languages: options.languages,
        flags: this.flags,
        items: options.items,
        routines: options.routines,
        locale: options.locale,
        localPlayerId: options.localPlayerId ?? LOCAL_PLAYER_ID,
        playerCharacter: options.playerCharacter,
        playerSpriteSet: options.playerSpriteSet,
      }
      for (const system of spec.runtime(ctx)) this.world.add(system)
    }

    // Bootstrap the session-singleton + default to editor mode.
    // Hosts that want to start in pure runtime (Full Run window) can
    // call `SessionState.unset(scene, EditorModeComponent)` and add a
    // `RuntimeModeComponent` right after construction.
    SessionState.set(this, new EditorModeComponent())
    // Seeded here, not by FlagSystem, so the spawn pass below already
    // reads the playthrough and never builds a thing in the wrong state.
    SessionState.set(this, new GameSaveStateComponent(options.saveRecord ?? initialSaveRecord(this.flags)))

    mapResource.addToScene(this)
    // Editor mode is the default, and the editor never simulates.
    setCollisionActive(this, false)
    this.logger.debug('MapScene initialized')
  }

  /**
   * Switch the language the running game shows its text in. Session
   * state of the host (the editor's "Test in"), never part of the data;
   * `undefined` = the project default.
   */
  setLocale(locale: string | undefined): void {
    for (const system of this.world.systemManager.systems) {
      if (system instanceof EventActionSystem || system instanceof AudioSystem || system instanceof SkipControlSystem) {
        system.setLocale(locale)
      }
    }
  }

  /**
   * Spawn a single placement live (used by `PlaceObjectCommand` / the undo
   * of a remove). Resolves the placement's definition through the entity
   * library + builds the entity via the component registry — same path as
   * the bulk `ObjectSpawnSystem`. No-op if the definition can't resolve.
   */
  spawnPlacement(placement: import('../types/data/index.ts').ObjectPlacement): void {
    const mapData = this.mapResource.mapData
    if (!mapData) return
    const def = resolvePlacementDefinition(placement, this.entityLibrary)
    if (!def) return
    const layersById = new Map(mapData.layers.map((l) => [l.id, l]))
    const entity = buildPlacementEntity(placement, def, this.mapResource, layersById, this.componentRegistry, {
      runtime: isRuntimeModeActive(this),
      world: SessionState.get(this, GameSaveStateComponent)?.world,
      held: heldViewOf(SessionState.get(this, GameSaveStateComponent)),
    })
    // Respect the global objects toggle for live spawns (place / undo).
    if (entity instanceof Actor && !areObjectsVisible(this)) entity.graphics.isVisible = false
    this.add(entity)
  }

  /**
   * Rebuild every placement actor's graphic for editor vs runtime mode.
   * In runtime the editor cell frame + logic markers (spawn-point /
   * teleport / trigger diamonds) are dropped so a playtest shows only
   * the real sprites; switching back restores the editor chrome. Called
   * by `Engine.setRuntimeMode`.
   */
  refreshPlacementGraphicsForMode(runtime: boolean): void {
    const placements = this.mapResource.mapData?.objectPlacements ?? []
    const byId = new Map(placements.map((p) => [p.id, p]))
    for (const entity of this.world.entityManager.entities) {
      if (!(entity instanceof Actor)) continue
      const placementId = entity.get(PlacementIdComponent)?.id
      if (!placementId) continue
      const placement = byId.get(placementId)
      if (!placement) continue
      const def = resolvePlacementDefinition(placement, this.entityLibrary)
      if (!def) continue
      applyPlacementGraphic(entity, def, this.mapResource, this.componentRegistry, { runtime })
    }
  }

  /** Despawn the live entity for a placement id (used by `RemoveObjectCommand`). */
  despawnPlacement(placementId: string): void {
    for (const entity of [...this.world.entityManager.entities]) {
      if (entity.get(PlacementIdComponent)?.id === placementId) {
        entity.kill()
        this.world.remove(entity, false)
      }
    }
  }
}
