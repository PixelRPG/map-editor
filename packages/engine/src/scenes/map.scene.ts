import {
  Actor,
  type Engine as ExcaliburEngine,
  type Entity,
  type EventEmitter,
  type ExcaliburGraphicsContext,
  Logger,
  Scene,
  type System,
} from 'excalibur'
import {
  EditorViewModeComponent,
  GameSaveStateComponent,
  heldViewOf,
  initialSaveRecord,
  LOCAL_PLAYER_ID,
  LooksOnComponent,
  PlacementIdComponent,
  PlayerComponent,
  SaveSessionComponent,
  PlayZoomLeftComponent,
  SpawnOverrideComponent,
  TitleStateComponent,
} from '../components/index.ts'
import type { GameSaveRecord } from '../components/game-save-state.component.ts'
import type { ComponentSpecRegistry } from '../entity/component-spec.ts'
import { resolvePlacementDefinition } from '../entity/data-access.ts'
import { BUILT_IN_COMPONENT_SPECS } from '../entity/registry.ts'
import type { RunChanges } from '../engine/project-of-run.ts'
import { applyPlacementGraphic } from '../entity/placement-graphic.ts'
import { buildPlacementEntity } from '../entity/spawn-placement.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { TileCoord } from '../services/actor-tile.ts'
import { applyEditorViewMode, areObjectsVisible } from '../services/editor-view.ts'
import { setCollisionActive } from '../services/collision-mode.ts'
import { showsBeginning, withoutBodies } from '../services/as-it-begins.ts'
import { isWorldHeld } from '../services/building-alone.ts'
import { type FindPlacement, friendsOfPlayer } from '../services/friend-home.ts'
import { friendLine } from '../services/friend-line.ts'
import { heroesIn, heroOf } from '../services/heroes.ts'
import { pictureClockOf } from '../services/picture-clock.ts'
import { placementById } from '../services/map-lookup.ts'
import { renewLooks } from '../services/come-in.ts'
import type { HeroFigureOf } from '../services/player-character.ts'
import { isRunPaused } from '../services/run-pause.ts'
import { isThere } from '../services/presence.ts'
import { isWorldAlive, setToolsHere } from '../services/runtime-mode.ts'
import { renewFlagValues } from '../services/renew-flags.ts'
import type { SaveHost } from '../services/save-store.ts'
import { isPutAway } from '../services/scene-life.ts'
import { declareTouchVerbs } from '../services/scene-touch.ts'
import { renewInRun, takeLibraryInRun } from '../services/thing-in-run.ts'
import { staySpent } from '../services/went-off.ts'
import type { AudioPlayer } from '../services/audio-service.ts'
import { enterStep, stepsIn } from '../services/frame-steps.ts'
import { gearPictures } from '../game-systems/gear-picture.ts'
import { type GameSystemRuntimeContext, type GameSystemSpec, systemsOf } from '../game-systems/game-system-spec.ts'
import { GearLookSystem } from '../systems/gear-look.system.ts'
import { HudSystem } from '../systems/hud.system.ts'
import {
  CameraControlSystem,
  MapEdgeSystem,
  HoldWalkerSystem,
  ObjectSpawnSystem,
  PictureBorderSystem,
  PointerGestureSystem,
  RouteOverlaySystem,
  SelectionHighlightSystem,
  SignsInRunSystem,
  TileEditorSystem,
  type ZoomByWheel,
} from '../systems/index.ts'
import {
  type CreditEntry,
  EngineEvent,
  type EngineEventMap,
  type EntityDefinition,
  type FlagData,
  type ItemDefinition,
  type ObjectPlacement,
  type ProjectLanguages,
  type RoutineDefinition,
  type SoundEntry,
  type TaskData,
  type UiHud,
} from '../types/index.ts'
import { mapEventsOf } from '../utils/engine-bus.ts'
import type { SceneChoice } from '../components/action-run.component.ts'
import { endScene } from '../services/end-scene.ts'
import type { Bits } from '../utils/in-slices.ts'
import { holdsMap } from '../utils/holds-map.ts'
import { RunRecord } from '../utils/run-record.ts'
import { SessionState } from '../utils/session-state.ts'
import { stepHeldScene } from './held-step.ts'
import { stepPausedScene } from './paused-step.ts'

/**
 * Everything a scene needs beyond its map + event bus. An options bag
 * rather than positional arguments because the game-system list and its
 * per-system config would otherwise push the constructor to seven
 * parameters.
 */
export interface MapSceneOptions {
  /** Build no things with the scene: a run begins right after and does, see {@link MapScene.rebuildThings}. */
  leavesThings?: boolean
  /** Project entity library — resolves `defId` placements at spawn time. */
  entityLibrary?: readonly EntityDefinition[]
  /** The project's authored-text languages (`GameProjectData.languages`). */
  languages?: ProjectLanguages
  /** The language of its plain strings (`GameProjectData.plainTextLanguage`). */
  plainTextLanguage?: string
  /** The project's named flags (`GameProjectData.flags`); a playthrough starts from their `initial`. */
  flags?: readonly FlagData[]
  /** The project's declared items (`GameProjectData.items`); a bag refuses any other id. */
  items?: readonly ItemDefinition[]
  /** The project's routines (`GameProjectData.routines`). */
  routines?: readonly RoutineDefinition[]
  /**
   * The playthrough's save record. Absent = a fresh one from the flags'
   * `initial` values. The loader passes the `RunRecord` all its maps share, so the
   * playthrough is one memory across rooms; only `Engine.newGame()`
   * starts over.
   */
  saveRecord?: RunRecord | GameSaveRecord
  /** Language the game shows text in; absent = project default (seam for the language picker). */
  locale?: string
  /** The project's maps, so that a door to one that is gone offers nothing. */
  mapIds?: readonly string[]
  /** A thing of any map that was loaded: a friend may live on another one than this. */
  findPlacement?: FindPlacement
  /** Where one comes in on the map with this id, the likeliest first (`waysInto`). */
  doorsInto?: (mapId: string) => readonly TileCoord[]
  /**
   * The key the local player's half of the save record is filed under
   * (`players[id]`). Supplied by the host; absent falls back to
   * `LOCAL_PLAYER_ID`. Never a peer id — see
   * `docs/concepts/save-record.md`.
   */
  localPlayerId?: string
  /** Where this game is saved; absent = it cannot be. */
  saves?: SaveHost
  /** See `GameSystemRuntimeContext.heroFigure`. */
  heroFigure?: HeroFigureOf
  /** A picture of any sheet of the project. */
  sprite?: GameSystemRuntimeContext['sprite']
  sheet?: GameSystemRuntimeContext['sheet']
  /**
   * The game systems this project runs — normally
   * `effectiveGameSystems(projectData)`. Each contributes its ECS
   * systems after the editor's own. Defaults to none, which yields a
   * scene you can edit but not play: the caller that has the project
   * decides what is switched on.
   */
  gameSystems?: readonly GameSystemSpec[]
  /**
   * This scene only shows a run that another device leads: no system that
   * `decides` is added. Whose hero is played here and whose is watched, see
   * `LooksOnComponent`. Absent = it leads.
   */
  looksOn?: { readonly plays: string | null; readonly watches: string | null }
  /**
   * Nobody at this device sees the map, but it is played: no system that
   * `senses` is added, and none of the editor's but the one that puts the things on the map.
   */
  isOutOfSight?: boolean
  /** The players whose heroes come in with this map, where the first player is on another one. */
  brings?: readonly string[]
  /** See `SeatedHeroesWorld.isOnTheirWay`. */
  isOnTheirWay?: (playerId: string) => boolean
  /** How many play when the scene begins; absent = one. */
  playing?: number
  /** What there is to do (`GameProjectData.tasks`). */
  tasks?: readonly TaskData[]
  /** The project's sound bank, for the `audio` system. */
  sounds?: readonly SoundEntry[]
  /** Who made the game (`GameProjectData.credits`). */
  credits?: readonly CreditEntry[]
  /** Plays bank entries; the host's `AudioService`, absent = no sound. */
  audio?: AudioPlayer
  /** True when the person wants no animation. */
  reducedMotion?: () => boolean
  /** How the wheel zooms in the editor, where the host has a page around the map. */
  byWheel?: ZoomByWheel
  /** The project's `ui.hud` as it is now; the one setting a run does not keep from its start. */
  hud?: () => UiHud | undefined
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
 * via `SessionState.ensure(this)`, and begins with the tools and a
 * world that stands still. `Engine.setRuntimeMode()` turns both to
 * switch between edit and playtest. See `docs/concepts/runtime-modes.md`,
 * `docs/concepts/editor-architecture.md` and
 * `docs/concepts/game-systems.md`.
 */
/** The game system that brings a friend along; its spec imports the systems, so it is named here. */
const COMPANION = 'companion'

/** Whether `system` shows text of its own, in the language of the run. */
function speaksToPlayer(system: object): system is { setLocale(locale: string | undefined): void } {
  return 'setLocale' in system && typeof system.setLocale === 'function'
}

export class MapScene extends Scene {
  private logger = Logger.getInstance()

  /** Project entity library — used to resolve `defId` placements at spawn time. */
  public entityLibrary: readonly EntityDefinition[]
  public flags: readonly FlagData[]
  /** The project's declared items; the Game memory panel's bag writes check against them. */
  public items: readonly ItemDefinition[]
  /** The components this scene may build — see {@link MapSceneOptions.componentRegistry}. The systems hold it, so in a run it stays the same object. */
  public readonly componentRegistry: ComponentSpecRegistry = {}

  /** What the scene brings itself: the editor's systems, and the one that puts the things on the map. */
  private ownSystems: System[] = []

  /** The game systems' ECS systems on this scene, in the order they were added. */
  private gameSystems: System[] = []

  /** Whether the systems have set the map up; a pause waits for that. */
  private stood = false

  constructor(
    public readonly mapResource: MapResource,
    /** The bus as this map has it: whoever has to tell its systems something says it here. */
    public readonly mapEvents: EventEmitter<EngineEventMap>,
    private options: MapSceneOptions = {},
  ) {
    super()
    mapEventsOf(this)?.followHeroes((playerId) => heroOf(this, playerId) !== null)
    this.entityLibrary = options.entityLibrary ?? []
    this.flags = options.flags ?? []
    this.items = options.items ?? []
    this.takeRegistry(options.componentRegistry)
    this.ownSystems = [...this.buildEditorSystems(), ...this.buildSpawnSystem()]
    for (const system of this.ownSystems) this.world.add(system)

    if (options.looksOn) {
      SessionState.set(this, new LooksOnComponent(options.looksOn.plays, options.looksOn.watches))
    }
    this.addGameSystems()

    // A map begins with the tools and a world that stands still. The loader
    // turns both right after construction for a map that a run comes to.
    setToolsHere(this, true)
    // Seeded here, not by FlagSystem, so the spawn pass below already
    // reads the playthrough and never builds a thing in the wrong state.
    SessionState.set(this, new GameSaveStateComponent(options.saveRecord ?? initialSaveRecord(this.flags)))
    // So is the number of those who play: a door for two is open when two come in.
    SessionState.get(this, GameSaveStateComponent)?.countPlaying(options.playing ?? 1)

    mapResource.addToScene(this)
    // Editor mode is the default, and the editor never simulates.
    setCollisionActive(this, false)
    this.logger.debug('MapScene initialized')
  }

  /** Build what is on the map before it begins. Without this it is built as it begins, all at once. */
  *prepareThings(): Bits<void> {
    for (const system of this.ownSystems) if (system instanceof ObjectSpawnSystem) yield* system.prepare(this)
  }

  /** See `endScene`. */
  endWhatIsUnderWay(choice: SceneChoice): boolean {
    return endScene({ ...this.systemContext(), scene: this }, this.engine, choice)
  }

  /** Whether this scene, and not another one of the same map, changes the map while a run is on. */
  holdMap(isHeld: boolean): void {
    for (const system of this.gameSystems) if (holdsMap(system)) system.holdMap(isHeld)
  }

  /** Let go of what the scene kept of its systems; they were ended by whoever retires it. */
  forgetSystems(): void {
    this.ownSystems = []
    this.gameSystems = []
  }

  /**
   * The one gate a pause has: the systems of a paused run are not stepped at
   * all, but for those `paused-step.ts` lists. A map entered during a pause
   * gets one step without time first, which puts the hero on it; one behind the
   * title page does not, because nobody begins that run.
   *
   * A long frame of a run is several steps, see `services/frame-steps.ts`, also
   * in a pause: its menu hears two short taps for two.
   */
  public override update(engine: ExcaliburEngine, elapsedMs: number): void {
    const count = isWorldAlive(this) ? stepsIn(elapsedMs) : 1
    const wasPaused = isRunPaused(this)
    for (let index = 0; index < count; index++) {
      enterStep(engine, index, count)
      this.step(engine, elapsedMs / count)
      // The rest of the frame belongs to nobody once a step began or ended a pause, ended the run or left the map.
      if (isRunPaused(this) !== wasPaused || !isWorldAlive(this) || isPutAway(this)) return
    }
  }

  private step(engine: ExcaliburEngine, elapsedMs: number): void {
    const paused = isRunPaused(this)
    if (paused && (this.stood || SessionState.get(this, TitleStateComponent))) {
      stepPausedScene(this, engine)
      return
    }
    // Not before whoever builds is off the map: a world that is held takes nobody off it.
    if (isWorldHeld(this) && this.stood && heroesIn(this).length === 0) {
      stepHeldScene(this, engine, this.ownSystems, elapsedMs)
      return
    }
    super.update(engine, paused ? 0 : elapsedMs)
    this.stood = this.isInitialized
    if (!paused && isWorldAlive(this)) this.countPlayTime(elapsedMs)
  }

  private countPlayTime(elapsedMs: number): void {
    const session = SessionState.get(this, SaveSessionComponent)
    if (session) session.playTimeMs += elapsedMs
  }

  /** Everything is drawn in a pause, and no picture moves on. */
  public override draw(ctx: ExcaliburGraphicsContext, elapsedMs: number): void {
    const passedMs = isRunPaused(this) || isWorldHeld(this) ? 0 : elapsedMs
    const clock = pictureClockOf(ctx)
    clock.ms += passedMs
    clock.isStill = this.options.reducedMotion?.() ?? false
    if (showsBeginning(this)) withoutBodies(this, () => super.draw(ctx, passedMs))
    else super.draw(ctx, passedMs)
  }

  /** The editor's, for the pointer, the camera and the edges of the picture. */
  private buildEditorSystems(): System[] {
    const { mapResource, mapEvents: events, options } = this
    if (options.isOutOfSight) return []
    return [
      // Before any consumer subscribes to its events: it owns the raw
      // `pointer.on('down/move/up')` listeners that drive `POINTER_TAP` /
      // `POINTER_DRAG_*`. First, so its `onInitialize` registers the producers
      // ahead of the tile-editor / camera consumers.
      new PointerGestureSystem(events),
      new CameraControlSystem(events, mapResource, options.reducedMotion, options.byWheel),
      new PictureBorderSystem(),
      new MapEdgeSystem(mapResource),
      new TileEditorSystem(events),
      new HoldWalkerSystem(),
      // Before the ring, which goes around a sign where the thing itself is not seen.
      new SignsInRunSystem(events),
      new SelectionHighlightSystem(),
      new RouteOverlaySystem(mapResource, events),
    ]
  }

  private buildSpawnSystem(): System[] {
    if (this.options.leavesThings) return []
    return [new ObjectSpawnSystem(this.mapResource, this.entityLibrary, this.componentRegistry, () => this.awayIds())]
  }

  private addGameSystems(): void {
    this.gameSystems = this.buildGameSystems()
    for (const system of this.gameSystems) this.world.add(system)
  }

  private buildGameSystems(): System[] {
    const { gameSystems: specs = [], looksOn, isOutOfSight } = this.options
    const role = { looksOn: looksOn !== undefined, isOutOfSight }
    return specs.flatMap((spec) => systemsOf(spec, this.systemContext(spec.id), role))
  }

  /** The first player at this device. */
  get localPlayerId(): string {
    return this.options.localPlayerId ?? LOCAL_PLAYER_ID
  }

  /** Whether nobody at this device sees the map. */
  get isOutOfSight(): boolean {
    return this.options.isOutOfSight === true
  }

  /**
   * The map comes into sight or goes out of it while it is played. What goes on
   * there goes on: only the systems that are for eyes, ears and hands, and the
   * editor's, are put in or taken out. They run in the order they have in a map
   * that was in sight from the start, and find what is open in the state of the scene.
   */
  setOutOfSight(isOutOfSight: boolean): void {
    if (isOutOfSight === this.isOutOfSight) return
    this.options = { ...this.options, isOutOfSight }
    const spawns = this.ownSystems.filter((system) => system instanceof ObjectSpawnSystem)
    this.exchangeSystems([...this.buildEditorSystems(), ...spawns])
  }

  /**
   * Put in and take out what makes the systems of this scene those its options ask for, and leave the others
   * alone. A game system builds all of its own at once. Of those that go on here the new ones are never begun,
   * and until then a system hears and holds nothing. Each class is there once.
   */
  private exchangeSystems(ownSystems: System[], isAnew: (system: System) => boolean = () => false): void {
    const before = [...this.ownSystems, ...this.gameSystems]
    const stays = before.filter((system) => !isAnew(system))
    const asBefore = (system: System) => stays.find((one) => one.constructor === system.constructor) ?? system
    this.ownSystems = ownSystems
    this.gameSystems = this.buildGameSystems().map(asBefore)
    const now = [...this.ownSystems, ...this.gameSystems]
    for (const system of before) if (!now.includes(system)) this.world.remove(system)
    for (const system of now) if (!before.includes(system)) this.world.add(system)
    putInOrder(this.world.systemManager.systems, now)
  }

  /**
   * Rules of the game go on or off in the run that goes on, or are set otherwise. Nobody is in the middle
   * of anything, or the leader of the run would have waited (`mayRulesChange`). What the run remembers stays.
   */
  takeRules(rules: Pick<MapSceneOptions, 'gameSystems' | 'gameSystemConfig' | 'componentRegistry'>): void {
    const before = { registry: { ...this.componentRegistry }, away: this.awayIds() }
    this.options = { ...this.options, ...rules }
    this.takeRegistry(rules.componentRegistry)
    if (!this.isOutOfSight) declareTouchVerbs(this, this.systemContext().touchButtons)
    const away = this.awayIds()
    if (!this.hasFriends) this.friendsGoHome(before.away)
    for (const id of away) if (!before.away.has(id)) this.despawnPlacement(id)
    // It knows its slots by heart.
    this.exchangeSystems(this.ownSystems, (system) => system instanceof HudSystem)
    this.rebuildThingsOf(before.registry)
  }

  /** Whoever came along stands at home, like in a game without the rule. Who says goodbye stays where they are until the next door, as ever. */
  private friendsGoHome(ids: ReadonlySet<string>): void {
    for (const friend of friendLine(this.world.entities)) this.removeEntity(friend)
    for (const placement of this.mapResource.mapData?.objectPlacements ?? []) {
      if (ids.has(placement.id)) this.standThing(placement)
    }
  }

  private takeRegistry(now: ComponentSpecRegistry = BUILT_IN_COMPONENT_SPECS): void {
    for (const type of Object.keys(this.componentRegistry)) delete this.componentRegistry[type]
    Object.assign(this.componentRegistry, now)
  }

  /** What every game system is given; `systemId`: with the settings of that one. */
  systemContext(systemId = ''): GameSystemRuntimeContext {
    const { options } = this
    const now = () => this.options
    const declared = <T>(of: (spec: GameSystemSpec) => readonly T[] | undefined) =>
      (now().gameSystems ?? []).flatMap((spec) => of(spec) ?? [])
    return {
      events: this.mapEvents,
      mapResource: this.mapResource,
      entityLibrary: this.entityLibrary,
      // This and the lists below are asked for each time as well: a rule may change in a run.
      get config() {
        return now().gameSystemConfig?.[systemId] ?? {}
      },
      tasks: options.tasks,
      sounds: options.sounds,
      credits: options.credits,
      audio: options.audio,
      reducedMotion: options.reducedMotion,
      componentRegistry: this.componentRegistry,
      languages: options.languages,
      // Asked for each time, for a run that goes on may get another one.
      get plainTextLanguage() {
        return now().plainTextLanguage
      },
      flags: this.flags,
      items: this.items,
      routines: options.routines,
      locale: options.locale,
      mapIds: options.mapIds,
      findPlacement: options.findPlacement,
      doorsHere: () => options.doorsInto?.(this.mapResource.mapData?.id) ?? [],
      localPlayerId: this.localPlayerId,
      brings: options.brings,
      isOnTheirWay: options.isOnTheirWay,
      saves: options.saves,
      heroFigure: options.heroFigure,
      sprite: options.sprite,
      sheet: options.sheet,
      get hudSlots() {
        return declared(({ hud }) => hud)
      },
      get touchButtons() {
        return declared(({ touchButtons }) => touchButtons)
      },
      get pausePages() {
        return declared(({ pausePages }) => pausePages)
      },
      hud: options.hud,
    }
  }

  /**
   * Take the project as it is now: things whose definition changed are
   * built again, flags nobody has written yet get their new `initial`. The other
   * game systems keep what they were built with until {@link renewGameSystems}.
   */
  takeProject(options: MapSceneOptions): void {
    const before = { library: this.entityLibrary, registry: { ...this.componentRegistry }, flags: this.flags }
    this.options = options
    this.entityLibrary = options.entityLibrary ?? []
    this.flags = options.flags ?? []
    this.items = options.items ?? []
    this.takeRegistry(options.componentRegistry)
    this.takeFlags(before.flags)
    this.rebuildChangedThings(before.library, before.registry)
    this.refreshOutfits()
  }

  /** The project of a run that goes on was changed, and what the systems hold of it is as it is now. */
  takeChanges({ entries, items }: RunChanges): void {
    // Whatever is not there yet will be built from the same lists.
    if (!this.ownSystems.some((system) => system instanceof ObjectSpawnSystem && system.isDone)) return
    takeLibraryInRun(this, entries)
    renewLooks(this, this.systemContext(), entries)
    if (items.size === 0) return
    this.mapEvents.emit(EngineEvent.ITEMS_RENEWED, { itemIds: [...items] })
    this.refreshOutfits()
  }

  /** What people on the map have on is seen while building, too, and as it looks by now, also in a run. */
  private refreshOutfits(): void {
    const pictures = gearPictures(this.systemContext())
    for (const system of this.gameSystems) if (system instanceof GearLookSystem) system.takePictures(pictures)
  }

  /**
   * Replace the game systems with new ones built from the project last
   * taken, so a run begins with the systems, items, languages and hero the
   * project has now. The scene itself stays, and with it the undo stack,
   * the selection, the zoom and the map.
   */
  renewGameSystems(): void {
    for (const system of this.gameSystems) this.world.remove(system)
    this.gameSystems = []
    this.stood = false
    // `PlayerSystem` spawns the first hero and hands it the camera, `SeatedHeroesSystem` the others. A restart is
    // too quick for it to take the camera back itself.
    for (const entity of [...this.world.entities]) if (entity.has(PlayerComponent)) this.removeEntity(entity)
    this.camera.clearAllStrategies()
    this.addGameSystems()
  }

  /**
   * Forget the run that was here: what it remembers and where it came in.
   * What it did to the things of the map is gone since it ended, see
   * {@link rebuildThings}. The undo stack, the selection and the zoom stay.
   * Not during a run.
   */
  forgetRun(): void {
    SessionState.unset(this, SpawnOverrideComponent)
    SessionState.unset(this, PlayZoomLeftComponent)
    const run = SessionState.get(this, GameSaveStateComponent)?.run ?? new RunRecord()
    run.begin(initialSaveRecord(this.flags))
    // Another component, for by that everybody knows another run (`runIn`).
    SessionState.set(this, new GameSaveStateComponent(run))
  }

  /**
   * Build every placed thing anew, for a run that has just begun or ended. The
   * editor gets the map as it was made, whatever was taken, opened, defeated
   * or led away. A run gets it as its record has it, and the place of whoever
   * comes along with the hero stays empty.
   */
  rebuildThings(): void {
    this.removeThings()
    const away = this.awayIds()
    for (const placement of this.mapResource.mapData?.objectPlacements ?? []) {
      if (!away.has(placement.id)) this.standThing(placement)
    }
    if (SessionState.get(this, EditorViewModeComponent)?.dimInactiveLayers) applyEditorViewMode(this)
  }

  /** Take every placed thing off the map, with what only the run knew, like something an enemy dropped. */
  removeThings(): void {
    for (const entity of [...this.world.entities]) if (entity.has(PlacementIdComponent)) this.removeEntity(entity)
  }

  /**
   * Who of this map comes along with a hero, so their place here is empty:
   * `CompanionSystem` builds them where that hero arrives.
   */
  private awayIds(): ReadonlySet<string> {
    if (!isWorldAlive(this)) return new Set()
    if (!this.hasFriends) return new Set()
    const map = this.mapResource.mapData
    const here = (mapId: string, placementId: string) =>
      mapId === map?.id ? placementById(map, placementId) : undefined
    const { record } = SessionState.get(this, GameSaveStateComponent) ?? {}
    const friends = Object.keys(record?.players ?? {}).flatMap((playerId) =>
      friendsOfPlayer(record, playerId, here, this.entityLibrary),
    )
    return new Set(friends.map(({ placement }) => placement.id))
  }

  /** Whether anybody can come along with a hero. */
  private get hasFriends(): boolean {
    return this.options.gameSystems?.some(({ id }) => id === COMPANION) ?? false
  }

  private takeFlags(before: readonly FlagData[]): void {
    const store = SessionState.get(this, GameSaveStateComponent)
    if (store?.commit(({ world }) => renewFlagValues(world, before, this.flags)))
      SessionState.notifyMutation(this, store)
  }

  /** Those a rule that went on or off has something for. */
  private rebuildThingsOf(before: ComponentSpecRegistry): void {
    const other = (type: string) => type in before !== type in this.componentRegistry
    for (const thing of this.mapResource.mapData?.objectPlacements ?? []) {
      const components = resolvePlacementDefinition(thing, this.entityLibrary)?.components ?? []
      if (components.some(({ type }) => other(type))) renewInRun(this, thing, thing)
    }
  }

  private rebuildChangedThings(oldLibrary: readonly EntityDefinition[], oldRegistry: ComponentSpecRegistry): void {
    const registryChanged = Object.keys(oldRegistry).join() !== Object.keys(this.componentRegistry).join()
    const old = new Map(oldLibrary.map((def) => [def.id, JSON.stringify(def)]))
    const now = new Map(this.entityLibrary.map((def) => [def.id, JSON.stringify(def)]))
    const things = (this.mapResource.mapData?.objectPlacements ?? []).filter(
      ({ defId }) => registryChanged || (defId !== undefined && old.get(defId) !== now.get(defId)),
    )
    if (things.length === 0) return
    const live = new Map<string, Entity>()
    for (const entity of this.world.entities) {
      const id = entity.get(PlacementIdComponent)?.id
      if (id) live.set(id, entity)
    }
    for (const thing of things) {
      // Somebody may have walked off in the world that goes on, or not be there any more.
      if (isWorldAlive(this)) {
        renewInRun(this, thing, thing)
        continue
      }
      const entity = live.get(thing.id)
      if (entity) this.removeEntity(entity)
      this.spawnPlacement(thing)
    }
  }

  private removeEntity(entity: Entity): void {
    entity.kill()
    this.world.remove(entity, false)
  }

  /** The languages of a run that goes on are others now, which its systems hold already. */
  takeLanguage(now: Pick<MapSceneOptions, 'locale' | 'plainTextLanguage'>): void {
    this.options = { ...this.options, ...now }
    this.setLocale(now.locale)
  }

  /**
   * Switch the language the running game shows its text in. Session
   * state of the host (the editor's "Test in"), never part of the data;
   * `undefined` = the project default.
   */
  setLocale(locale: string | undefined): void {
    for (const system of this.world.systemManager.systems) {
      if (speaksToPlayer(system)) system.setLocale(locale)
    }
  }

  /**
   * Spawn a single placement live (used by `PlaceObjectCommand` / the undo
   * of a remove). Resolves the placement's definition through the entity
   * library + builds the entity via the component registry — same path as
   * the bulk `ObjectSpawnSystem`. No-op if the definition can't resolve, and
   * for somebody who is with the hero.
   */
  spawnPlacement(placement: ObjectPlacement): void {
    if (!this.awayIds().has(placement.id)) this.standThing(placement)
  }

  private standThing(placement: ObjectPlacement): void {
    const mapData = this.mapResource.mapData
    if (!mapData) return
    const def = resolvePlacementDefinition(placement, this.entityLibrary)
    if (!def) return
    const store = SessionState.get(this, GameSaveStateComponent)
    if (isWorldAlive(this) && !isThere(placement, def, store)) return
    const layersById = new Map(mapData.layers.map((l) => [l.id, l]))
    const entity = buildPlacementEntity(placement, def, this.mapResource, layersById, this.componentRegistry, {
      runtime: isWorldAlive(this),
      world: store?.world,
      held: heldViewOf(store),
    })
    // An undo can bring back what went off on this visit.
    if (isWorldAlive(this)) staySpent(this, mapData.id, placement.id, entity)
    // Respect the global objects toggle for live spawns (place / undo).
    if (entity instanceof Actor && !areObjectsVisible(this)) entity.graphics.isVisible = false
    this.add(entity)
  }

  /**
   * Rebuild every placement actor's graphic, for pictures that arrived late.
   * In runtime without the editor cell frame + logic markers (spawn-point /
   * teleport / trigger diamonds).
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
    if (!runtime) this.refreshOutfits()
  }

  /** The pictures of the sheets are others now: whoever stands or walks here is drawn from them. */
  refreshPictures(): void {
    const isAlive = isWorldAlive(this)
    this.refreshPlacementGraphicsForMode(isAlive)
    if (isAlive) renewLooks(this, this.systemContext())
  }

  /** Despawn the live entity for a placement id (used by `RemoveObjectCommand`). */
  despawnPlacement(placementId: string): void {
    for (const entity of [...this.world.entityManager.entities]) {
      if (entity.get(PlacementIdComponent)?.id === placementId) this.removeEntity(entity)
    }
  }
}

/**
 * Put `ours` into the order they are given in, among those of one priority: Excalibur puts one
 * that comes later behind all others of its priority. Its own were there before any of ours.
 */
function putInOrder(systems: System[], ours: readonly System[]): void {
  const isOurs = new Set(ours)
  const priorityOf = (system: System) => (system.constructor as typeof System).priority
  const all = [...systems.filter((system) => !isOurs.has(system)), ...ours]
  systems.splice(0, systems.length, ...all.sort((a, b) => priorityOf(a) - priorityOf(b)))
}
