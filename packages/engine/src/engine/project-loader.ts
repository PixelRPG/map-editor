import { type Actor, type Color, type Engine as ExcaliburEngine, type Loader, Logger, type Scene } from 'excalibur'
import { GainNewsComponent } from '../components/gain-news.component.ts'
import { PlayerNewsComponent } from '../components/player-news.component.ts'
import { SaveNewsComponent } from '../components/save-news.component.ts'
import { TaskNewsComponent } from '../components/task-news.component.ts'
import {
  type GameSaveRecord,
  GameSaveStateComponent,
  initialSaveRecord,
} from '../components/game-save-state.component.ts'
import {
  PlayCameraComponent,
  PlayerActorComponent,
  SaveSessionComponent,
  SpawnOverrideComponent,
  VisitGoesOnComponent,
  GameOverStateComponent,
  PausedComponent,
} from '../components/index.ts'
import { findArrivals, waysInto } from '../format/arrivals.ts'
import type { SaveFile } from '../format/save-file.ts'
import { friendHomes } from '../services/friend-home.ts'
import { effectiveComponentRegistry, effectiveGameSystems } from '../game-systems/registry.ts'
import { audioGameSystem } from '../game-systems/specs/audio.ts'
import { handOnMenuOverRun } from '../services/menu-state.ts'
import { MUSIC_CROSSFADE_MS } from '../services/music-plan.ts'
import { copyMap, type MapCopy, restOfMap } from '../sync/map-copy.ts'
import type { LookOnStart } from '../play-line/onlooker.ts'
import { GameProjectResource } from '../resource/GameProjectResource.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { MapScene, type MapSceneOptions } from '../scenes/map.scene.ts'
import type { AudioSettings } from '../services/audio-settings.ts'
import type { SoundShelf } from '../services/sound-shelf.ts'
import { arriveAsBuilder, forgetBuilder, handOnHold, leaveAsBuilder } from '../services/builder-leaves.ts'
import { areFriendsIn, isBuiltAlone } from '../services/building-alone.ts'
import { clearColour } from '../services/clear-colour.ts'
import { setCollisionActive } from '../services/collision-mode.ts'
import { handOnLearned } from '../services/hinted-players.ts'
import { comeOnto } from '../services/come-in.ts'
import { forgetDoor, isLeaving, takeDoor, whoGoes } from '../services/door-taken.ts'
import { looksOn } from '../services/looks-on.ts'
import { letGoOfTiles, whose } from '../services/hero-arrival.ts'
import { takeAcross } from '../services/hero-leaves.ts'
import { type HeroStart, heroStart } from '../services/hero-start.ts'
import { heroesIn, heroOf, isHeroOf, sitsOut, standingOf } from '../services/heroes.ts'
import { placementById } from '../services/map-lookup.ts'
import { startFlags } from '../services/start-flag.ts'
import { resolvePlayerCharacter } from '../services/player-character.ts'
import { renewFlagValues } from '../services/renew-flags.ts'
import { gameNamed, type MapData, nameText, type ProjectLanguages, textLanguages } from '../types/data/index.ts'
import { pauseRun } from '../services/run-pause.ts'
import { isHeld, isPutAway, livingMaps, shownMapOf } from '../services/scene-life.ts'
import { saveSessionOfRun } from '../services/save-session.ts'
import { SaveLoadFailure, SavePlace, savedRunOf, type SavedStand } from '../services/save-load.ts'
import { captureSnapshot, restoreSnapshot } from '../services/save-snapshot.ts'
import type { SaveHost, SaveSlotId, SaveStore } from '../services/save-store.ts'
import { type LoadedPictures, shownCredits } from '../services/shown-credits.ts'
import { waitFor } from '../services/map-waits.ts'
import { isSeatedOverLine } from '../services/seats.ts'
import { refreshWallOverlayFor } from '../services/wall-overlay.ts'
import { howManyPlay } from '../services/who-plays.ts'
import { isBuiltInRun, isWorldAlive, setToolsHere, setWorldAlive } from '../services/runtime-mode.ts'
import {
  EngineEvent,
  type EngineEventMap,
  EngineStatus,
  type Facing,
  type GameProjectData,
  type ProjectLoadOptions,
} from '../types/index.ts'
import { ProjectLoadInProgressError } from './project-load-in-progress.error.ts'
import { editsForRun, projectOfRun, type RecordEdit, type RunChanges, takeRecordEdits } from './project-of-run.ts'
import { ProjectScreenLoader } from './project-screen-loader.ts'
import { mayRulesChange } from './rules-in-run.ts'
import { RunSounds } from './run-sounds.ts'
import type { ZoomByWheel } from '../systems/camera-control.system.ts'
import { type EngineBus, mapEventsOf } from '../utils/engine-bus.ts'
import { formatError } from '../utils/format-error.ts'
import { RunRecord } from '../utils/run-record.ts'
import { frameTurns, inSlices, type Turns } from '../utils/in-slices.ts'
import { SessionState } from '../utils/session-state.ts'
import { MapsElsewhere } from './maps-elsewhere.ts'
import { closeScene, emptyScene, swapInScene } from './scene-swap.ts'

/**
 * Excalibur's `Loader` exposes events through an untyped `on`; this is
 * the narrow view of it, so each handler receives a typed payload.
 */
interface LoaderEventMap {
  progress: { progress: number }
  error: unknown
  complete: undefined
  afterload: undefined
}

/** Per-map-switch options — see {@link ProjectLoader.loadMap}. */
export interface MapLoadOptions {
  readonly spawnOverride?: { tileX: number; tileY: number; facing?: Facing }
  readonly keepRuntimeMode?: boolean
  /** Whose hero goes through the door; the others are taken along. Absent = the player of this device. */
  readonly goesFirst?: string
  /** Leave the things of the map to the run that begins next, see `MapSceneOptions.leavesThings`. */
  readonly leavesThings?: boolean
}

/** What a scene is built with besides the project. */
interface SceneStart {
  record?: GameSaveRecord
  /** The run is on when the scene appears, and the hero is as the record says. */
  running: boolean
  /** Whoever is here builds in it, and goes on doing so on this map. */
  isBuilding?: boolean
  /** The same run goes on, through a door: what lies on its floors stays. */
  goesOn?: boolean
  spawnOverride?: SpawnOverrideComponent
  leavesThings?: boolean
  looksOn?: MapSceneOptions['looksOn']
  /** How many play where another device leads; absent = those who are seated here. */
  playing?: number
  /** Their heroes come in with it, while others are on another map of the run. */
  brings?: readonly string[]
  /** It is played beside the map on the screen. */
  isOutOfSight?: boolean
}

type Door = EngineEventMap[EngineEvent.TELEPORT_REQUESTED]

/** Who goes from one map of a run to another. */
interface Crossing {
  readonly mapId: string
  readonly from: MapScene
  readonly playerIds: readonly string[]
  readonly at: HeroStart
}

/** Where a run began. */
export interface RunBeginning {
  readonly mapId: string
}

/** What the loader needs back from the engine that owns it. */
export interface ProjectLoaderHost {
  readonly excalibur: ExcaliburEngine
  readonly events: EngineBus
  /**
   * Clear colour for maps that declare no `backgroundColor` of their own.
   * The GJS host paints its scratchpad backdrop here because GLArea alpha
   * compositing is unreliable on that stack; the browser host leaves it
   * `Color.Transparent` so the page behind the canvas shows through.
   */
  readonly backdropColor: Color
  setStatus(status: EngineStatus): void
  /** Whether the world of the CURRENT scene is alive, read before a switch is performed. */
  isWorldAlive(): boolean
  /** Which of these somebody here reads a run in; `undefined` = the project default. */
  playLocale(languages: ProjectLanguages | undefined): string | undefined
  /**
   * The key the local player's half of the save record is filed under.
   * A stable per-installation id the host supplies, never a peer id —
   * see `docs/concepts/save-record.md`.
   */
  localPlayerId(): string
  /**
   * Directory of the engine package, where `builtin:<id>` sounds live under
   * `assets/sounds`. `undefined` = this host ships none, so built-in
   * sounds stay silent. Project-relative sounds do not need it.
   */
  soundAssetRoot?(): string | undefined
  /** True when the person wants no animation; a music crossfade is then a cut. */
  reducedMotion?(): boolean
  /** How the wheel zooms in the editor, see `EditorCamera.byWheel`. */
  byWheel?: ZoomByWheel
  /** The person's volume, mute and caption wishes (device config); absent = the defaults. */
  audioSettings?(): AudioSettings | undefined
  /** Where the sounds are kept that come from the device that leads a run. */
  soundShelf(): SoundShelf
  /** The saves of the loaded project; absent or `null` = this host cannot save. */
  saveStore?(): SaveStore | null
  /** Whether this peer plays in somebody else's session. */
  isGuest?(): boolean
  /** Whether a door may lead to that map now, `false` has said why. */
  mayGoTo(mapId: string): boolean
}

/**
 * Owns project + map loading: the two operations that create the
 * engine's world rather than editing it.
 *
 * Scene switching lives here because it is the only place that knows
 * how a `MapScene` is composed — which player character to hand it,
 * which session-singleton state must be planted BEFORE `goToScene` (the
 * scene's systems read it during their initialize pass), and which
 * per-scene state has to be carried across the switch by hand because
 * scenes are rebuilt from data every time.
 */
export class ProjectLoader {
  private readonly logger = Logger.getInstance()
  private resource: GameProjectResource | null = null
  /**
   * The project as the scene last took it. The host edits
   * `resource.data` at any time; a run keeps this copy until it ends,
   * through every door it takes.
   */
  private taken: GameProjectData | null = null
  /** The same of a run that another device leads. */
  private led: GameProjectData | null = null
  /** What is heard in a run, and the files that came for it. */
  readonly sounds: RunSounds
  private activeMapId: string | null = null
  private _activeMapBackgroundColor: string | null = null

  /**
   * The `backgroundColor` the ACTIVE map declares, or null when it
   * declares none. The engine reads it so a later backdrop change (a
   * light/dark theme flip on the host) repaints only the maps that are
   * showing the backdrop rather than overriding a map's own colour.
   */
  public get activeMapBackgroundColor(): string | null {
    return this._activeMapBackgroundColor
  }
  /**
   * The startup-map load kicked off from the loader's `afterload` event.
   *
   * Excalibur emits `afterload` synchronously and discards whatever the
   * handler returns, so an `async` handler keeps running after
   * `excalibur.start()` has already resolved. Parking the promise here
   * lets {@link loadProject} await it, which is what makes "the project
   * is loaded" mean "and its startup map is on screen" rather than "and
   * a map load is still in flight behind your back".
   */
  private startupMapLoad: Promise<void> | null = null
  /** The maps of a host that keeps them itself (`ProjectLoadOptions.mapData`). */
  private hostMapData: ProjectLoadOptions['mapData']
  private hostPicture: ProjectLoadOptions['pictureOf']
  /** Set for the duration of a {@link loadProject} — see the guard there. */
  private loadInFlight = false
  /** The last map change asked for. They run one after the other: two at once would leave a mix of both. */
  private lastChange: Promise<unknown> = Promise.resolve()
  /** Project loads and map changes that are not over yet — see {@link whenSettled}. */
  private changesUnderWay = 0
  private readonly waitingForSettled: Array<() => void> = []
  /** Where the run that is on began, through every door and save since; `null` outside a run. */
  private beginning: RunBeginning | null = null
  /** How many runs began from a save or anew; a door of an earlier one leads nowhere any more. */
  private begun = 0
  /** Where those stood who were not on the map of the first player when the run on was saved, and who of them waits for that map to open. */
  private apart: { readonly stands: ReadonlyMap<string, SavedStand>; readonly onTheirWay: Set<string> } | null = null
  /** Somebody went through a door, and the map has not changed yet. */
  private isDoorTaken = false
  /** How often the host stopped the run; a run asked for before that does not begin. */
  private stops = 0

  /** What the run remembers; every scene that is built gets this one. */
  private readonly memory = new RunRecord()

  /** The maps of the run that are played beside the one on the screen. */
  private readonly elsewhere: MapsElsewhere

  constructor(private readonly host: ProjectLoaderHost) {
    this.elsewhere = new MapsElsewhere(host.excalibur)
    this.sounds = new RunSounds({
      bank: () => this.taken?.sounds ?? [],
      pathOf: (path) => this.soundPath(path),
      assetRoot: () => host.soundAssetRoot?.(),
      settings: () => host.audioSettings?.(),
      shelf: () => host.soundShelf(),
      changed: () => {
        for (const scene of livingMaps(host.excalibur)) mapEventsOf(scene)?.emit(EngineEvent.SOUNDS_CHANGED, {})
      },
    })
  }

  /** Currently loaded project resource, `null` until `loadProject` completes. */
  get gameProjectResource(): GameProjectResource | null {
    return this.resource
  }

  /**
   * Id of the map that is live, or `null` before the first
   * {@link loadMap}. `loadProject` activates the project's
   * `startup.initialMapId` on its own, so a host that wants to know
   * which map it ended up with has to ask rather than assume none.
   */
  get currentMapId(): string | null {
    return this.activeMapId
  }

  /**
   * Load a project and leave its startup map on screen.
   *
   * Resolves only once that map load has finished, so
   * {@link currentMapId} is answerable the moment this returns — a
   * caller that reads it earlier gets `null` and asks for a map load the
   * engine is already performing.
   *
   * Refuses to start while another load is in flight. Two overlapping
   * `excalibur.start()` calls on one Excalibur engine DEADLOCK: the
   * second overwrites `Engine._loader` mid-flight and neither
   * `Loader.load()` ever reaches its `afterload`, so no map is loaded
   * and both callers wait forever with nothing thrown. Reporting that as
   * an error is the difference between a bug you can see and an editor
   * that silently sits on an empty scene.
   */
  async loadProject(projectPath: string, options?: ProjectLoadOptions): Promise<void> {
    if (this.loadInFlight) {
      throw new ProjectLoadInProgressError(projectPath)
    }
    this.loadInFlight = true
    try {
      await this.settling(this.runProjectLoad(projectPath, options))
    } finally {
      this.loadInFlight = false
    }
  }

  private async runProjectLoad(projectPath: string, options?: ProjectLoadOptions): Promise<void> {
    this.host.setStatus(EngineStatus.LOADING)
    this.logger.info(`[Engine] Loading project: ${projectPath}`)

    this.startupMapLoad = null
    this.elsewhere.endAll()
    this.hostMapData = options?.mapData
    this.hostPicture = options?.pictureOf
    this.led = null
    void this.sounds.end()
    this.resource = new GameProjectResource(projectPath, {
      preloadAllSpriteSets: options?.preloadAllSpriteSets ?? true,
      preloadAllMaps: options?.preloadAllMaps ?? false,
      projectData: options?.projectData,
      mapData: options?.mapData,
    })

    const loader = new ProjectScreenLoader([this.resource])
    this.wireLoaderEvents(loader, projectPath, options)

    await this.host.excalibur.start(loader)
    // `start()` resolves when the loader is done; the startup map is
    // loaded from the loader's `afterload` handler, whose promise
    // Excalibur does not await. Await it here so the project is fully on
    // screen — and `currentMapId` truthful — before this returns.
    await this.startupMapLoad
    this.takeCanvasSize()
  }

  /**
   * Excalibur's loader keeps the canvas size it found and puts it back when
   * done, so a resize in between is lost: the game is stretched into the
   * canvas, and what the host covers is measured in other units than the game's.
   */
  private takeCanvasSize(): void {
    const { screen, canvas } = this.host.excalibur
    const { offsetWidth: width, offsetHeight: height } = canvas
    // A canvas that is not on screen has no size to take.
    if (width > 0 && height > 0) screen.resolution = { width, height }
    screen.applyResolutionAndViewport()
  }

  /**
   * Load a map and switch the active scene to it.
   *
   * `options.spawnOverride` plants a {@link SpawnOverrideComponent} on
   * the NEW scene's session-singleton BEFORE `goToScene`, so
   * `heroStart` deterministically sees it when the
   * scene initialises — no reliance on event-tick ordering. Used by the
   * teleport flow to position the player at the arrival tile.
   * `options.keepRuntimeMode` carries the play state across the switch
   * (mode markers are per-scene), so a mid-play teleport stays in play,
   * and with it the player's zoom step and the zoom the editor gets back.
   *
   * Re-entering a previously visited map rebuilds the scene from data
   * (no scene instance is reused) — every room starts over. What the
   * run remembers comes along in the save record.
   *
   * Whoever builds while friends play goes there alone: the friends play on where they are.
   */
  loadMap(mapId: string, options?: MapLoadOptions): Promise<void> {
    return this.inTurn(async () => {
      // Before anybody looks who is in: they may come and go while it loads.
      const mapResource = await this.resource?.loadMap(mapId)
      const { currentScene: from } = this.host.excalibur
      const isWithFriends = from instanceof MapScene && isBuiltInRun(from) && areFriendsIn(this.host.excalibur)
      if (mapResource && isWithFriends) await this.buildOn(mapId, mapResource, from)
      else await this.changeMap(mapId, options)
    })
  }

  private inTurn<T>(change: () => Promise<T>): Promise<T> {
    const turn = this.lastChange.then(change)
    this.lastChange = turn.catch(() => {})
    return this.settling(turn)
  }

  /** Count `change` as under way until it is over, either way. */
  private settling<T>(change: Promise<T>): Promise<T> {
    this.changesUnderWay++
    const over = () => {
      if (--this.changesUnderWay > 0) return
      for (const tell of this.waitingForSettled.splice(0)) tell()
    }
    void change.then(over, over)
    return change
  }

  /**
   * `null` when the engine stands on a map, else a promise for that moment.
   * In between, what is changed on the map being loaded may or may not be seen
   * by the scene under construction.
   */
  whenSettled(): Promise<void> | null {
    if (this.changesUnderWay === 0) return null
    return new Promise((resolve) => this.waitingForSettled.push(resolve))
  }

  /** Whether a project is being loaded or a map change is under way. */
  get isChanging(): boolean {
    return this.changesUnderWay > 0
  }

  /** The host stopped: a run it asked for before does not begin after all. */
  stopped(): void {
    this.stops++
    this.beginning = null
    this.apart = null
    this.elsewhere.endAll()
  }

  /** The host began a run on the open map. */
  started(): void {
    this.beginning = this.activeMapId === null ? null : { mapId: this.activeMapId }
  }

  private untilStopped(): () => boolean {
    const { stops } = this
    return () => stops === this.stops
  }

  /**
   * Bring `mapId` (default: the map the game begins with) onto the screen and
   * let `start` begin the run there. `false` when there is no such map to go
   * to or the host stopped meanwhile.
   */
  newGame(mapId: string | undefined, start: () => void): Promise<boolean> {
    return this.begin(() => {
      const target = mapId ?? this.resource?.data.startup.initialMapId
      return target ? { mapId: target } : null
    }, start)
  }

  /** {@link newGame} where the run that is on began; without one, or without that map, on the open map. */
  restart(start: () => void): Promise<boolean> {
    return this.begin(() => {
      const beginning = this.beginning
      const activeMapId = this.activeMapId
      const isThere = this.resource?.data.maps.some(({ id }) => id === beginning?.mapId)
      return beginning && isThere ? beginning : activeMapId === null ? null : { mapId: activeMapId }
    }, start)
  }

  /** `where` is asked when it is this run's turn: a map change asked for before may still be under way. */
  private begin(where: () => RunBeginning | null, start: () => void): Promise<boolean> {
    const isWanted = this.untilStopped()
    return this.inTurn(async () => {
      const beginning = where()
      if (!beginning || !isWanted()) return false
      await this.fetchDoorsTo(beginning.mapId)
      if (!isWanted()) return false
      this.elsewhere.endAll()
      if (beginning.mapId !== this.activeMapId) await this.changeMap(beginning.mapId)
      if (!isWanted()) return false
      this.begun++
      this.apart = null
      this.beginning = beginning
      start()
      return true
    })
  }

  /** See `Engine.loadSave`. */
  async loadSave(file: SaveFile, slotId?: SaveSlotId, sitDown?: () => void): Promise<SaveLoadFailure | null> {
    const isWanted = this.untilStopped()
    const result = await this.inTurn(() => this.goOnFrom(file, slotId, isWanted, sitDown)).catch((error: unknown) => {
      this.logger.error('[Engine] a save could not be loaded:', formatError(error))
      return SaveLoadFailure.Failed
    })
    const slot = slotId && { slotId }
    if (typeof result === 'string') this.host.events.emit(EngineEvent.SAVE_LOAD_FAILED, { reason: result, ...slot })
    else mapEventsOf(this.host.excalibur.currentScene)?.emit(EngineEvent.SAVE_LOADED, { ...result, ...slot })
    return typeof result === 'string' ? result : null
  }

  /**
   * Like a door, with the save in the place of the run that is left. All that
   * can go wrong comes before anything is changed.
   */
  private async goOnFrom(
    file: SaveFile,
    slotId: SaveSlotId | undefined,
    isWanted: () => boolean,
    /** Before the heroes are built, one for each seat. */
    sitDown?: () => void,
  ): Promise<SaveLoadFailure | { mapId: string; place: SavePlace }> {
    const resource = this.resource
    if (!resource) return SaveLoadFailure.NoProject
    if (file.projectId !== resource.data.id) return SaveLoadFailure.OtherGame
    if (this.host.isGuest?.()) return SaveLoadFailure.Guest
    const { record, mapId, isSavedMap, at, others, apart } = savedRunOf(file, this.host.localPlayerId(), resource.data)
    const mapResource = await resource.loadMap(mapId)
    for (const home of friendHomes(record)) await this.loadFriendsHome(resource, home)
    if (!isWanted()) return SaveLoadFailure.Stopped

    sitDown?.()
    const { taken } = this
    this.taken = projectOfRun(resource.data)
    // Whoever is in goes back to where they were, too. Whoever is not here yet may be waited for in a moment.
    const isIn = (playerId: string) => isSeatedOverLine(this.host.excalibur, playerId)
    const { apart: apartBefore } = this
    const onTheirWay = new Set([...apart.keys()].filter(isIn))
    this.apart = { stands: apart, onTheirWay }
    const spawnOverride = at ? new SpawnOverrideComponent(at.tileX, at.tileY, at.facing, true, others) : undefined
    const scene = this.buildScene(mapResource, { record, running: true, spawnOverride })
    if (isSavedMap) SessionState.set(scene, new VisitGoesOnComponent())
    scene.once('initialize', () => {
      const session = SessionState.get(scene, SaveSessionComponent)
      if (!session) return
      const { record: _, ...header } = file
      session.playTimeMs = file.playTimeMs
      session.saves = { header, slots: new Set(slotId && [slotId]) }
      if (file.savedAt !== null) session.saves.lastSavedAt = Date.parse(file.savedAt)
    })
    // The new scene asks for its music when its own sound is there. The one before is needed again if this fails.
    const before = this.sounds.setAside()
    this.elsewhere.endAll()
    const left = this.host.excalibur.currentScene
    const asBefore = () => {
      before.back()
      Object.assign(this, { taken, apart: apartBefore })
    }
    await this.show(mapId, mapResource, scene, { running: true, asBefore })
    before.end()
    if (left instanceof MapScene) emptyScene(left)
    this.begun++
    void this.openWhereTheyWere([...onTheirWay])
    // Out of the editor straight into a save: that is where this run began.
    this.beginning ??= { mapId }
    void this.sounds.load()
    this.announce(mapId, scene)

    const stands = heroOf(scene, this.host.localPlayerId())?.get(PlayerActorComponent)
    const { tileX, tileY } = spawnOverride ?? {}
    const isThere = at !== null && stands?.lastTileX === tileX && stands?.lastTileY === tileY
    return { mapId, place: !isSavedMap ? SavePlace.StartMap : isThere ? SavePlace.Saved : SavePlace.SpawnPoint }
  }

  /**
   * `playerId` has just got a seat in the run that goes on from a save. If they were on another
   * map than the first player, that one is opened and waits for them; else they come in beside the first.
   */
  waitWhereTheyWere(playerId: string): void {
    if (!this.apart?.stands.has(playerId)) return
    this.apart.onTheirWay.add(playerId)
    void this.openWhereTheyWere([playerId])
  }

  /** Until it is open none of them has a hero. */
  private async openWhereTheyWere(playerIds: readonly string[]): Promise<void> {
    const { apart } = this
    if (!apart) return
    const { stands, onTheirWay } = apart
    // The end of a run, a new one and another save each put something else there.
    const isSameRun = () => apart === this.apart
    const mapIds = new Set(playerIds.flatMap((playerId) => stands.get(playerId)?.mapId ?? []))
    for (const mapId of mapIds) {
      const there = new Map(
        playerIds.flatMap((playerId) => {
          const stand = stands.get(playerId)
          return stand?.mapId === mapId ? [[playerId, stand.at] as const] : []
        }),
      )
      await this.inTurn(() => this.openFor(mapId, there, isSameRun))
        // Then they come in beside the first player.
        .catch((error: unknown) => this.logger.error(`[Engine] "${mapId}" did not open:`, formatError(error)))
      for (const playerId of there.keys()) onTheirWay.delete(playerId)
    }
  }

  /** A map of the save goes on beside the one on the screen, with these people where they were. */
  private async openFor(mapId: string, there: ReadonlyMap<string, HeroStart>, isSameRun: () => boolean): Promise<void> {
    const { resource, activeMapId } = this
    if (!resource || !isSameRun() || mapId === activeMapId) return
    const mapResource = await resource.loadMap(mapId)
    const played = this.elsewhere.get(mapId)
    if (played) {
      for (const playerId of there.keys()) waitFor(played, playerId, true)
      return
    }
    const [[first, at], ...others] = there
    const spawnOverride = new SpawnOverrideComponent(at.tileX, at.tileY, at.facing, true, new Map(others))
    const brings = [first, ...others.map(([playerId]) => playerId)]
    const turns = frameTurns(this.host.excalibur, isSameRun)
    const scene = await this.makeSceneInSlices(mapResource, { brings, spawnOverride }, turns)
    if (!scene) return
    SessionState.set(scene, new VisitGoesOnComponent())
    await this.elsewhere.add(mapId, scene)
  }

  /**
   * Let the heroes of `playerIds` go on with the run on another map, which is
   * played beside the one on the screen until nobody is on it any more. They
   * play at other devices: nobody here sees or hears it. Not for the first player.
   *
   * @returns whether they are there. `false` when no run is on, one of them has
   * no hero on the map on the screen, or that is the map they should go to.
   */
  playElsewhere(mapId: string, playerIds: readonly string[], at: HeroStart): Promise<boolean> {
    return this.inTurn(async () => {
      const { resource } = this
      if (!resource || !this.host.isWorldAlive()) return false
      const isSameRun = this.untilStopped()
      // Before anything is looked at: the run may have gone on meanwhile, and a map that does not load is an error.
      await resource.loadMap(mapId)
      const from = this.host.excalibur.currentScene
      if (!(from instanceof MapScene) || mapId === this.activeMapId || this.elsewhere.has(mapId)) return false
      if (playerIds.length === 0 || playerIds.includes(this.host.localPlayerId())) return false
      return this.goAcross({ mapId, from, playerIds, at }, isSameRun)
    })
  }

  /** `playerIds` go from one map of the run to another one: played already, on the screen or beside it, or new. */
  private async goAcross({ mapId, from, playerIds, at }: Crossing, isSameRun: () => boolean): Promise<boolean> {
    const { resource } = this
    if (!resource) return false
    const mapResource = await resource.loadMap(mapId)
    const areHere = () => playerIds.every((playerId) => heroOf(from, playerId))
    const turns = frameTurns(this.host.excalibur, () => isSameRun() && areHere())
    if (!turns.isWanted()) return false
    const { currentScene: shown } = this.host.excalibur
    const played = mapId === this.activeMapId && shown instanceof MapScene ? shown : this.elsewhere.get(mapId)
    const start = { brings: playerIds, spawnOverride: new SpawnOverrideComponent(at.tileX, at.tileY, at.facing) }
    const scene = played ?? (await this.makeSceneInSlices(mapResource, start, turns))
    if (!scene) return false
    // From here to where they stand on the other map nothing waits, so no frame finds them on none.
    const world = { ...from.systemContext(), scene: from }
    const heroes = playerIds.flatMap((playerId) => heroOf(from, playerId) ?? [])
    const rested = heroes.filter(sitsOut).map(whose)
    const stood = heroes.map(whereTheyStand)
    for (const hero of heroes) takeAcross(world, hero)
    if (played) {
      this.comeOnto(played, playerIds, at)
      spareWhoRested(played, rested)
      return true
    }
    await this.elsewhere.add(mapId, scene).catch((error: unknown) => {
      this.bringBack(from, stood)
      throw error
    })
    spareWhoRested(scene, rested)
    return true
  }

  /**
   * The same for those who sit at this screen, which shows the other map from now on. The one
   * they leave is played on beside it, by whoever is there. Like any door of theirs it is done at once.
   */
  private async goWithScreen({ mapId, from, playerIds, at }: Crossing, isSameRun: () => boolean): Promise<boolean> {
    const { resource, activeMapId } = this
    if (!resource || activeMapId === null) return false
    if (mapId === activeMapId) return this.goAcross({ mapId, from, playerIds, at }, isSameRun)
    const mapResource = await resource.loadMap(mapId)
    const heroes = playerIds.flatMap((playerId) => heroOf(from, playerId) ?? [])
    if (!isSameRun() || heroes.length < playerIds.length) return false
    const played = this.elsewhere.release(mapId)
    const spawnOverride = new SpawnOverrideComponent(at.tileX, at.tileY, at.facing)
    const brings = playerIds.filter((playerId) => playerId !== this.host.localPlayerId())
    const start = { record: this.memory.record, running: true, spawnOverride, brings }
    const scene = played ?? this.makeScene(mapResource, start)
    handOnCamera(scene, from)
    const rested = heroes.filter(sitsOut).map(whose)
    const stood = heroes.map(whereTheyStand)
    for (const hero of heroes) takeAcross({ ...from.systemContext(), scene: from }, hero)
    await this.show(mapId, mapResource, scene, { running: true, goesOn: true }).catch((error: unknown) => {
      this.bringBack(from, stood)
      throw error
    })
    if (played) {
      played.setOutOfSight(false)
      this.comeOnto(played, playerIds, at)
    }
    this.playOnBeside(from, activeMapId, scene, mapId)
    spareWhoRested(scene, rested)
    return true
  }

  /** `from` was on the screen until now and is played on beside it; `scene` has its place. */
  private playOnBeside(from: MapScene, fromId: string, scene: MapScene, mapId: string): void {
    // What the run has once goes with the screen.
    const saving = SessionState.get(from, SaveSessionComponent)
    if (saving) this.handOnSaving(scene, saving, true)
    if (SessionState.get(from, PausedComponent)?.byPlayer) pauseRun(scene)
    this.elsewhere.take(fromId, from)
    from.setOutOfSight(true)
    SessionState.unset(from, PausedComponent)
    if (saving) Object.assign(saving, { autosaveDue: false, askedByStep: false, momentDue: false })
    this.announce(mapId, scene)
    this.handOnNews(scene, from)
    // They were told on this screen, and it is another map's now.
    SessionState.set(from, new SaveNewsComponent())
    SessionState.unset(from, PlayerNewsComponent)
    handOnLearned(scene, from)
  }

  /**
   * Whoever builds while friends play goes on building on another map, and nobody goes along: a map with
   * somebody on it, or that waits for them, is played on beside the screen, and any other ends with the next frame.
   */
  private async buildOn(mapId: string, mapResource: MapResource, from: MapScene): Promise<void> {
    const { activeMapId } = this
    if (activeMapId === null || mapId === activeMapId) return
    const played = this.elsewhere.release(mapId)
    const { record } = this.memory
    const scene = played ?? this.makeScene(mapResource, { record, running: true, isBuilding: true })
    await this.show(mapId, mapResource, scene, { running: false, goesOn: true })
    if (played) {
      arriveAsBuilder(played, from)
      setToolsHere(played, true)
      played.setOutOfSight(false)
      refreshWallOverlayFor(played)
    }
    leaveAsBuilder(from, from.mapEvents)
    setToolsHere(from, false)
    forgetBuilder(from)
    refreshWallOverlayFor(from)
    this.playOnBeside(from, activeMapId, scene, mapId)
  }

  /** Those who did not get away are where they were, if anybody plays there still. */
  private bringBack(scene: MapScene, stood: readonly { playerId: string; at: HeroStart }[]): void {
    if (!isPutAway(scene)) for (const { playerId, at } of stood) this.comeOnto(scene, [playerId], at)
  }

  /** Somebody went through a door where others stay, or on a map beside the screen: they go, and the others play on. */
  private leadOn(from: MapScene, door: Door): void {
    const goes = whoGoes(from, door)
    const playerIds = (goes ?? heroesIn(from).map(whose)).filter((playerId) => !isLeaving(from, playerId))
    if (playerIds.length === 0) return
    const { targetMapId: mapId, targetTileX: tileX, targetTileY: tileY, facing } = door
    const isNotStopped = this.untilStopped()
    // A game that is lost or at its end leads nobody anywhere.
    const isSameRun = () => isNotStopped() && !SessionState.get(from, GameOverStateComponent)
    const { excalibur } = this.host
    const isScreen = playerIds.includes(this.host.localPlayerId()) && excalibur.currentScene === from
    const lead = async () => {
      // Whoever is lost on the way holds up nobody.
      for (let who = playerIds; who.length > 0; ) {
        const crossing = { mapId, from, playerIds: who, at: { tileX, tileY, facing } }
        if (await (isScreen ? this.goWithScreen(crossing, isSameRun) : this.goAcross(crossing, isSameRun))) break
        const left = who.filter((playerId) => heroOf(from, playerId))
        if (left.length === who.length) return
        who = left
      }
      if (isScreen) return
      // Another map is a reason to save, as soon as it is calm for everybody.
      const run = saveSessionOfRun(this.host.excalibur.currentScene)
      if (run) run.momentDue = true
    }
    void this.behindDoor(from, mapId, goes, lead).finally(() => stayHere(from))
  }

  /** `lead` is the way to `mapId`, when it is its turn and the run is still the same. Meanwhile nothing begins for `playerIds`. */
  private behindDoor(
    from: Scene,
    mapId: string,
    playerIds: readonly string[] | null,
    lead: () => Promise<void>,
  ): Promise<void> {
    takeDoor(from, playerIds)
    const { begun } = this
    return this.inTurn(async () => {
      if (begun !== this.begun) return
      if (this.host.mayGoTo(mapId)) await lead()
      else stayHere(from)
    })
      .catch((err) => {
        this.logger.error(`teleport to "${mapId}" failed:`, formatError(err))
        this.host.events.emit(EngineEvent.ERROR, {
          message: `Teleport to "${mapId}" failed`,
          cause: err instanceof Error ? err : new Error(String(err)),
        })
      })
      .finally(() => forgetDoor(from, playerIds))
  }

  /**
   * The scene of a map somebody comes to who is not at this screen, ready but for its beginning. It takes
   * several frames, so that the map on the screen does not stand still. `null` = nobody wants it any more.
   */
  private async makeSceneInSlices(
    mapResource: MapResource,
    { brings, spawnOverride }: Required<Pick<SceneStart, 'brings' | 'spawnOverride'>>,
    turns: Turns,
  ): Promise<MapScene | null> {
    if (!(await inSlices(mapResource.tileMapsInBits(), turns))) return null
    await turns.next()
    if (!turns.isWanted()) return null
    const { record } = this.memory
    const scene = this.makeScene(mapResource, { record, running: true, spawnOverride, brings, isOutOfSight: true })
    if (await inSlices(scene.prepareThings(), turns)) {
      await turns.next()
      if (turns.isWanted()) return scene
    }
    closeScene(scene)
    emptyScene(scene)
    return null
  }

  /** A map that is played beside the one on the screen. */
  mapElsewhere(mapId: string): MapScene | undefined {
    return this.elsewhere.get(mapId)
  }

  /** Have the maps of a scene at hand that another device plays. One that does not come is missing then. */
  async prepareMaps(mapIds: readonly string[]): Promise<void> {
    if (this.resource) for (const id of mapIds) await this.loadFriendsHome(this.resource, id)
  }

  /** A loaded map as it is now: what was painted since it is on a screen is in its tilemaps until somebody asks. */
  mapNow(mapId: string): MapData | undefined {
    const loaded = this.resource?.maps.get(mapId)
    loaded?.syncShadowToMapData()
    return loaded?.mapData
  }

  /** The same for a device whose copy is older. Without who built what: no run asks. */
  copyOf(mapId: string): MapCopy | null {
    const map = this.mapNow(mapId)
    if (!map) return null
    const { taken: _, history: __, ...copy } = copyMap(map)
    return { ...copy, rest: restOfMap(map) }
  }

  /** The file of a sheet's picture, as the host has it. */
  pictureOf(spriteSetId: string): Uint8Array | null {
    return this.hostPicture?.(spriteSetId) ?? null
  }

  /** The project as the run that is on has it, here or at the device that leads. */
  get runProject(): GameProjectData | null {
    const { resource, host } = this
    if (!resource) return null
    const scene = host.excalibur.currentScene
    const leads = this.taken && scene && isWorldAlive(scene) && !looksOn(scene)
    return leads ? this.taken : this.ledProject(resource)
  }

  isMapOfRun(mapId: string): boolean {
    return this.runProject?.maps.some(({ id }) => id === mapId) ?? false
  }

  /** Of a game that another device leads only those files are here that came with it. */
  private soundPath(path: string): string | null {
    const { resource, taken, led } = this
    if (!resource) return null
    const isLed = taken !== null && taken === led
    const isHere = !isLed || (resource.data.sounds ?? []).some((sound) => sound.path === path)
    return isHere ? resource.resolvePath(path) : null
  }

  /** What the leader said of it stays when the scene changes, the line breaks or a new one is begun. */
  private ledProject(resource: GameProjectResource): GameProjectData {
    this.led ??= projectOfRun(resource.data)
    return this.led
  }

  /** The leader has another project than this device: theirs is played, and the one that is open here stays as it is. */
  takeLedProject(project: GameProjectData): void {
    this.led = projectOfRun(project)
  }

  /** The leader changed these records of it. */
  takeLedEdits(edits: readonly RecordEdit[]): void {
    if (this.resource && edits.length > 0) this.inRun(takeRecordEdits(this.ledProject(this.resource), edits))
  }

  /**
   * The host changed the project while somebody plays. What counts at once is in the run from now on,
   * on every map of it. Answers what that is, for the other devices.
   */
  renewRun(): readonly RecordEdit[] {
    const { taken, resource } = this
    if (!taken || !resource) return []
    const edits = editsForRun(taken, resource.data, this.mayRulesChange())
    if (edits.length === 0) return []
    const before = [...(taken.flags ?? [])]
    const changes = takeRecordEdits(taken, edits)
    this.memory.commit(({ world }) => renewFlagValues(world, before, taken.flags ?? []))
    this.inRun(changes)
    return edits
  }

  /** Whether every rule the host switched can go on or off now, in the middle of the run that is on. */
  mayRulesChange(): boolean {
    const { taken, resource, host } = this
    if (!taken || !resource) return true
    return !this.isChanging && mayRulesChange(taken, resource.data, livingMaps(host.excalibur))
  }

  private inRun(changes: RunChanges): void {
    const rules = changes.hasOtherSystems && this.taken ? rulesOf(this.taken) : null
    // What plays goes on by itself, whoever asked for it.
    if (rules && !rules.gameSystems.includes(audioGameSystem)) {
      this.sounds.player.stopMusic?.(this.host.reducedMotion?.() ? 0 : MUSIC_CROSSFADE_MS)
    }
    if (changes.hasOtherSounds) void this.sounds.take()
    for (const scene of livingMaps(this.host.excalibur)) {
      if (!(scene instanceof MapScene)) continue
      if (changes.hasOtherLanguages && this.taken) {
        const { languages, plainTextLanguage } = this.taken
        scene.takeLanguage({ locale: this.host.playLocale(languages), plainTextLanguage })
      }
      if (rules) scene.takeRules(rules)
      scene.takeChanges(changes)
    }
  }

  /** What one can read the game on the screen in. Whoever plays along may have another copy of it open. */
  get languages(): ProjectLanguages | undefined {
    const { resource } = this
    const scene = this.host.excalibur.currentScene
    return resource && scene && looksOn(scene) ? this.ledProject(resource).languages : resource?.data.languages
  }

  /** Show the run another device leads, on a map {@link prepareMaps} has brought. Like a door, but nothing is decided here. */
  lookOn({ mapId, byDoor, record, plays, watches, playing, begin }: LookOnStart): Promise<void> {
    return this.inTurn(async () => {
      const { resource } = this
      if (!resource) throw new Error('Project not loaded')
      const mapResource = await resource.loadMap(mapId)
      this.taken = this.ledProject(resource)
      const scene = this.buildScene(mapResource, { record, running: true, playing, looksOn: { plays, watches } })
      scene.once('initialize', () => {
        // Everybody is where the leader has them, but for whoever is played here.
        setCollisionActive(scene, plays !== null)
        begin(scene, scene.systemContext())
      })
      this.elsewhere.endAll()
      const left = this.host.excalibur.currentScene
      // Whoever looks into their bag while the others go through a door still looks into it.
      if (left) handOnMenuOverRun(scene, left)
      await this.show(mapId, mapResource, scene, { running: true })
      if (left instanceof MapScene) {
        if (byDoor) this.handOnNews(scene, left)
        emptyScene(left)
      }
      this.begun++
      void this.sounds.take()
      this.announce(mapId, scene)
    })
  }

  /** Who comes along is described on the map they live on. Without it the run goes on, and they stand at home. */
  private async loadFriendsHome(resource: GameProjectResource, mapId: string): Promise<void> {
    if (!resource.data.maps.some(({ id }) => id === mapId)) return
    await resource.loadMap(mapId).catch((error: unknown) => {
      this.logger.warn(`[Engine] the map of a friend could not be loaded:`, formatError(error))
    })
  }

  private async changeMap(mapId: string, options?: MapLoadOptions): Promise<void> {
    const resource = this.resource
    if (!resource) {
      throw new Error('Project not loaded')
    }
    // Capture BEFORE the switch — it reads the current scene.
    const isAlive = this.host.isWorldAlive()
    const isBuilding = isAlive && isBuiltAlone(this.host.excalibur.currentScene)
    const carryRuntime = isBuilding || ((options?.keepRuntimeMode ?? false) && isAlive)

    this.logger.info(`Loading map: ${mapId}`)
    const mapResource = await resource.loadMap(mapId)
    // The playthrough is one memory across rooms: the new scene inherits
    // the old one's record (flags, thing state, players) instead of a fresh one.
    const current = this.host.excalibur.currentScene
    if (isBuilding && current instanceof MapScene) leaveAsBuilder(current, current.mapEvents)
    const { taken, beginning } = this
    // Mid-run that includes the hit points of every hero; a map opened in the editor starts its own run.
    const registry = effectiveComponentRegistry(this.taken)
    if (carryRuntime) {
      const first = options?.goesFirst ?? this.host.localPlayerId()
      const others = heroesIn(current).filter((hero) => !isHeroOf(hero, first))
      if (current instanceof MapScene) letGoOfTiles({ scene: current, events: current.mapEvents }, others)
    }
    const rested = carryRuntime ? heroesIn(current).filter(sitsOut).map(whose) : []
    const carried = carryRuntime
      ? captureSnapshot(current, registry)
      : current && SessionState.get(current, GameSaveStateComponent)?.record
    if (!carryRuntime) {
      this.taken = projectOfRun(resource.data)
      this.beginning = null
    }
    if (!carryRuntime) this.elsewhere.endAll()
    const spawn = options?.spawnOverride
    // Whoever is on the map the door leads to is met there: it goes on, and is not played twice.
    const played = this.elsewhere.release(mapId)
    const whoComes = played ? heroesIn(current).map(whose) : []
    const start = {
      record: carried ?? undefined,
      running: carryRuntime,
      isBuilding,
      goesOn: carryRuntime,
      leavesThings: options?.leavesThings,
      spawnOverride: spawn && new SpawnOverrideComponent(spawn.tileX, spawn.tileY, spawn.facing),
    }
    const scene = this.buildScene(mapResource, start, played)
    if (carryRuntime && SessionState.get(current, PausedComponent)?.byPlayer) pauseRun(scene)

    const left = carryRuntime ? SessionState.get(current, SaveSessionComponent) : null
    const asBefore = () => Object.assign(this, { taken, beginning })
    await this.show(mapId, mapResource, scene, { running: carryRuntime && !isBuilding, asBefore })
    if (isBuilding) handOnHold(scene, current)
    if (played) {
      // They are seen and heard as they arrive.
      played.setOutOfSight(false)
      this.comeOnto(played, whoComes, spawn)
    }
    if (left) this.handOnSaving(scene, left, mapId !== this.activeMapId)
    // Somebody may have asked while the scenes changed places.
    if (carryRuntime && SessionState.get(current, PausedComponent)?.byPlayer) pauseRun(scene)
    this.announce(mapId, scene)
    if (carryRuntime) this.handOnNews(scene, current)
    if (carryRuntime) handOnLearned(scene, current)
    // A last hit was dealt on the way out, or the story ended there.
    const over = carryRuntime ? SessionState.get(current, GameOverStateComponent) : null
    if (over) SessionState.set(scene, new GameOverStateComponent(over.ending))
    spareWhoRested(scene, rested)
    // Not earlier: all of the above is read from it.
    if (current instanceof MapScene) emptyScene(current)
  }

  /** `playerIds` come onto a map that is played already. Nothing waits in here, so no frame finds them on none. */
  private comeOnto(scene: MapScene, playerIds: readonly string[], at: HeroStart | undefined): void {
    const context = scene.systemContext()
    const start = at ?? heroStart(scene, scene.mapResource, context.doorsHere ?? (() => []))
    comeOnto(scene, context, playerIds, start)
  }

  /**
   * A scene that is ready to be shown: a new one, or `played`, which goes on.
   * A run on the current one hands its zoom on.
   */
  private buildScene(mapResource: MapResource, start: SceneStart, played?: MapScene): MapScene {
    const left = this.host.excalibur.currentScene
    // It stays on the screen until the new one stands, and writes on.
    if (left) SessionState.get(left, GameSaveStateComponent)?.leaveRun()
    mapEventsOf(left)?.leave()
    const { traces } = this.memory
    this.memory.begin(start.record ?? initialSaveRecord(this.taken?.flags), start.goesOn ? traces : undefined)
    const scene = played ?? this.makeScene(mapResource, start)
    if (start.running && left) handOnCamera(scene, left)
    return scene
  }

  private makeScene(
    mapResource: MapResource,
    { record, running, isBuilding, spawnOverride, leavesThings, looksOn, playing, brings, isOutOfSight }: SceneStart,
  ): MapScene {
    const options = {
      ...this.sceneOptions(this.memory),
      leavesThings,
      looksOn,
      brings,
      isOutOfSight,
      playing: playing ?? howManyPlay(this.host.excalibur),
    }
    const scene = new MapScene(mapResource, this.host.events.forMap(), options)
    // `initialize` comes when every hero stands on the new map and before its first frame.
    if (running && record) {
      const registry = effectiveComponentRegistry(this.taken)
      scene.once('initialize', () => restoreSnapshot(scene, record, registry))
    }
    // Session-singleton state must be in place BEFORE goToScene so the
    // scene's systems read it during their initialize pass.
    if (spawnOverride) SessionState.set(scene, spawnOverride)
    if (running) {
      if (isBuilding) arriveAsBuilder(scene, this.host.excalibur.currentScene)
      else setToolsHere(scene, false)
      setWorldAlive(scene, true)
    }
    // On the screen `teleport` hears it. A map can leave the screen while it is played.
    // What is brought to its end while nobody is there ends in the save record.
    if (!looksOn)
      scene.mapEvents.on(EngineEvent.TELEPORT_REQUESTED, (door) => {
        if (shownMapOf(scene) !== scene && !isHeld(scene)) this.leadOn(scene, door)
      })
    return scene
  }

  /**
   * When that fails, everything is as it was, `asBefore` puts back what the caller changed, and this throws.
   * With `goesOn` the map before is played on, by whoever stays there.
   */
  private async show(
    mapId: string,
    mapResource: MapResource,
    scene: MapScene,
    { running, asBefore, goesOn }: { readonly running: boolean; asBefore?(): void; readonly goesOn?: boolean },
  ): Promise<void> {
    // Map-declared room colour → GL clear colour. A colour *actor* would
    // go through Excalibur's `Rectangle` Raster (2D-canvas rasterise),
    // which the GJS canvas path doesn't survive — the clear colour is
    // pure GL and also matches the original-game semantic (fill the
    // screen, tiles on top). A map without one falls back, outside a run,
    // to the HOST's backdrop colour, NOT to `Color.Transparent`: Excalibur's
    // `Color.Transparent` is white at alpha 0, so on any host where the
    // canvas cannot composite its alpha (GTK's GLArea) the area around
    // the map clears to opaque WHITE instead of the editor backdrop.
    const { _activeMapBackgroundColor: colourBefore } = this
    const { backgroundColor: clearBefore, currentScene: left } = this.host.excalibur
    this._activeMapBackgroundColor = mapResource.mapData.backgroundColor ?? null
    this.host.excalibur.backgroundColor = clearColour(this._activeMapBackgroundColor, running, this.host.backdropColor)

    // Re-entry drops the stale scene instance so the room rebuilds fresh
    // from data, and the switch is AWAITED so the engine is actually
    // showing `scene` before `MAP_LOADED` claims it is — see
    // {@link swapInScene} for both contracts and what breaks without them.
    const events = mapEventsOf(scene)
    const isPlayed = scene.isInitialized
    events?.show()
    const entersAgain = left instanceof MapScene && left.mapResource === mapResource
    if (entersAgain) left.holdMap(false)
    await swapInScene(this.host.excalibur, mapId, scene, goesOn).catch((error: unknown) => {
      asBefore?.()
      this._activeMapBackgroundColor = colourBefore
      this.host.excalibur.backgroundColor = clearBefore
      if (isPlayed) this.elsewhere.take(mapId, scene)
      else {
        closeScene(scene)
        emptyScene(scene)
      }
      if (left instanceof MapScene) this.stayOn(left)
      if (entersAgain) this.takeMapAgain(left)
      throw error
    })
  }

  /** The next map could not be shown, so everybody is still on `scene`, which goes on with what it remembers. */
  private stayOn(scene: MapScene): void {
    mapEventsOf(scene)?.stay()
    SessionState.get(scene, GameSaveStateComponent)?.rejoin(this.memory)
  }

  /** The new scene of the same map had its tiles. */
  private takeMapAgain(scene: MapScene): void {
    scene.mapResource.addToScene(scene)
    scene.holdMap(true)
  }

  private announce(mapId: string, { mapEvents, mapResource }: MapScene): void {
    this.activeMapId = mapId
    this.logger.info(`Map ${mapResource.mapData.name} loaded`)
    mapEvents.emit(EngineEvent.MAP_LOADED, { mapId })
  }

  /** The lines that tell what is new go on where the map before had them. */
  private handOnNews(scene: Scene, left: Scene): void {
    const news = SessionState.get(left, TaskNewsComponent)
    if (news) SessionState.set(scene, new TaskNewsComponent(news.told, news.line, news.known))
    const gained = SessionState.get(left, GainNewsComponent)
    if (gained) SessionState.set(scene, new GainNewsComponent(gained.gains, gained.shownMs))
    const saved = SessionState.get(left, SaveNewsComponent)
    if (saved?.news) SessionState.set(scene, new SaveNewsComponent(saved.news, saved.shownMs))
    const players = SessionState.get(left, PlayerNewsComponent)
    if (players) SessionState.set(scene, new PlayerNewsComponent(players.news, players.shownMs))
  }

  /** The run goes on in `scene`, and what saving remembers of it. Another map is a reason to save by itself. */
  private handOnSaving(scene: MapScene, left: SaveSessionComponent, isOtherMap: boolean): void {
    const arrived = SessionState.get(scene, SaveSessionComponent)
    if (!arrived) return
    // A map that was played beside the screen has counted the same time.
    arrived.playTimeMs = left.playTimeMs
    arrived.saves = left.saves
    arrived.autosaveDue ||= isOtherMap || left.autosaveDue
    arrived.askedByStep ||= left.askedByStep
    arrived.momentDue ||= left.momentDue
    arrived.msSinceAutosave = left.msSinceAutosave
    arrived.movedSinceAutosave ||= left.movedSinceAutosave
  }

  /** What counts at once in the run that is on, and is not in it yet. */
  editsSince(): readonly RecordEdit[] {
    return this.taken && this.resource ? editsForRun(this.taken, this.resource.data) : []
  }

  /** Hand `scene` the project as it is now. Not while a run is played: that keeps what it started with. */
  updateScene(scene: MapScene): void {
    if (!this.resource) return
    this.taken = projectOfRun(this.resource.data)
    scene.takeProject(this.sceneOptions())
  }

  /**
   * What a scene needs of the project. The player's sprite-set is
   * resolved at the PROJECT level: character-only sprite-sets (e.g. the
   * hero's) live on the project, not in any map JSON.
   */
  private sceneOptions(saveRecord?: RunRecord): MapSceneOptions {
    const projectData = this.taken
    // Where the project's switched-on game systems become runtime: the
    // effective system list contributes its ECS systems, and the
    // effective component registry gates what the spawn pipeline builds
    // so a component whose system is off stays dormant instead of running.
    return {
      isOnTheirWay: (playerId: string) => this.apart?.onTheirWay.has(playerId) ?? false,
      entityLibrary: projectData?.entityLibrary ?? [],
      languages: projectData?.languages,
      plainTextLanguage: projectData?.plainTextLanguage,
      mapIds: projectData?.maps.map(({ id }) => id),
      findPlacement: (mapId, placementId) =>
        projectData?.maps.some(({ id }) => id === mapId)
          ? placementById(this.resource?.maps.get(mapId)?.mapData, placementId)
          : undefined,
      doorsInto: (mapId) =>
        waysInto(findArrivals({ entityLibrary: projectData?.entityLibrary }, this.knownMaps()), mapId, {
          startMapId: projectData?.startup?.initialMapId,
          mapIds: projectData?.maps.map(({ id }) => id) ?? [],
        }),
      flags: projectData?.flags,
      items: projectData?.items,
      routines: projectData?.routines,
      saveRecord,
      locale: this.host.playLocale(projectData?.languages),
      localPlayerId: this.host.localPlayerId(),
      saves: this.saveHost(),
      heroFigure: (number) => {
        const character = resolvePlayerCharacter(projectData, number)
        return character ? { character, spriteSet: this.resource?.spriteSets.get(character.spriteSetId) } : {}
      },
      sprite: ({ spriteSetId, spriteId }) => this.resource?.spriteSets.get(spriteSetId)?.sprites[spriteId]?.clone(),
      sheet: (spriteSetId) => this.resource?.spriteSets.get(spriteSetId),
      ...rulesOf(projectData),
      tasks: projectData?.tasks,
      sounds: projectData?.sounds,
      credits: projectData ? shownCredits(projectData, this.loadedPictures()) : undefined,
      audio: this.sounds.player,
      reducedMotion: () => this.host.reducedMotion?.() ?? false,
      byWheel: this.host.byWheel,
      hud: () => this.resource?.data.ui?.hud,
    }
  }

  /** The maps as far as they are known: all of a host that keeps them, else those that were loaded. */
  private knownMaps(): MapData[] {
    return (this.resource?.data.maps ?? []).flatMap(
      ({ id }) => this.hostMapData?.(id) ?? this.resource?.maps.get(id)?.mapData ?? [],
    )
  }

  /**
   * Have the maps with a door to `mapId` at hand where the hero begins at one:
   * on a map without a start. One that does not come has no door, and the game
   * begins all the same.
   */
  private async fetchDoorsTo(mapId: string): Promise<void> {
    const { resource } = this
    if (!resource || this.hostMapData) return
    const { mapData } = await resource.loadMap(mapId)
    if (startFlags(mapData, resource.data.entityLibrary ?? []).length > 0) return
    await Promise.all(resource.data.maps.map(({ id }) => resource.loadMap(id).catch(() => null)))
  }

  private loadedPictures(): LoadedPictures {
    const maps = [...(this.resource?.maps.values() ?? [])]
    return {
      maps: maps.flatMap(({ mapData }) => mapData ?? []),
      sheet: (id) => this.resource?.spriteSets.get(id)?.data,
    }
  }

  private saveHost(): SaveHost | undefined {
    if (!this.taken) return undefined
    const { id: projectId, name: projectName, maps } = this.taken
    const languages = textLanguages(this.taken)
    const mapCalled = (mapId: string) => maps.find(({ id }) => id === mapId)
    return {
      projectId,
      projectName,
      title: nameText(gameNamed(this.taken), languages),
      mapName: (mapId) => mapCalled(mapId)?.name,
      mapTitle: (mapId) => {
        const map = mapCalled(mapId)
        return map?.name === undefined ? undefined : nameText(map, languages)
      },
      store: () => this.host.saveStore?.() ?? null,
      isGuest: () => this.host.isGuest?.() ?? false,
    }
  }

  private wireLoaderEvents(loader: Loader, projectPath: string, options?: ProjectLoadOptions): void {
    const loaderEvents = loader as unknown as {
      on<E extends keyof LoaderEventMap>(name: E, handler: (payload: LoaderEventMap[E]) => void): void
    }

    loaderEvents.on('progress', (event) => {
      if (typeof event?.progress === 'number') {
        this.logger.debug(`Loading progress: ${Math.round(event.progress * 100)}%`)
      }
    })

    loaderEvents.on('error', (error) => {
      this.logger.error('Loader error:', error)
      this.host.setStatus(EngineStatus.ERROR)
      this.host.events.emit(EngineEvent.ERROR, {
        message: 'Loader error',
        cause: error instanceof Error ? error : new Error(String(error)),
      })
    })

    loaderEvents.on('complete', () => {
      this.logger.info('Loading complete')
    })

    // Excalibur emits `afterload` synchronously and ignores what the
    // handler returns, so this body outlives `excalibur.start()`. Park
    // its promise where `loadProject` can await it rather than letting a
    // map load run unobserved behind the caller.
    loaderEvents.on('afterload', () => {
      this.startupMapLoad = this.openStartupMap(projectPath, options)
    })
  }

  /** The tail of a project load: announce it, then open its startup map. */
  private async openStartupMap(projectPath: string, options?: ProjectLoadOptions): Promise<void> {
    this.logger.info('GameProjectResource loaded successfully')
    this.resource?.debugInfo()
    this.host.events.emit(EngineEvent.PROJECT_LOADED, { projectPath, options })

    const initialMapId = options?.initialMapId ?? this.resource?.data.startup.initialMapId
    if (initialMapId) {
      try {
        await this.loadMap(initialMapId, { leavesThings: options?.playsAtOnce })
      } catch (error) {
        // The editor goes on to the map it wants; a game that is played has nothing to show.
        if (!options?.startMapMayFail) {
          this.host.setStatus(EngineStatus.ERROR)
          throw error
        }
        this.logger.warn(`[Engine] the start map did not load: ${formatError(error)}`)
      }
    }

    this.host.setStatus(EngineStatus.READY)
  }

  /**
   * Perform a teleport requested by `TeleportSystem` (which has no
   * engine reference). Carries the play state to the target scene and
   * plants the arrival tile as a spawn override. A failed teleport (e.g.
   * a missing target map) would otherwise leave the player mid-transition
   * with no scene switch, so it surfaces as an engine `ERROR` rather than
   * a console warning.
   *
   * Where somebody stays only they go (`leadOn`, see `whoGoes`). Else all heroes on the map go along,
   * and the first door counts until the map has changed: a second one would pull them on from there.
   */
  teleport(door: Door): void {
    if (this.isDoorTaken) return
    const { currentScene: from } = this.host.excalibur
    // Whoever builds stays on the map they build on, also where a list takes everybody along.
    if (from instanceof MapScene && (isBuiltInRun(from) || whoGoes(from, door))) {
      this.leadOn(from, door)
      return
    }
    this.isDoorTaken = true
    let isLate = false
    const lead = async () => {
      const isGone = this.host.excalibur.currentScene !== from
      // The screen went another way meanwhile, and this door is for whoever stayed. Or somebody
      // came in who was on their way already, and it would take them right back.
      if (isGone || (from instanceof MapScene && whoGoes(from, door))) isLate = true
      else await this.changeMap(door.targetMapId, throughDoor(door))
    }
    void this.behindDoor(from, door.targetMapId, null, lead).finally(() => {
      this.isDoorTaken = false
      if (isLate && from instanceof MapScene) this.leadOn(from, door)
    })
  }
}

function throughDoor({ targetTileX: tileX, targetTileY: tileY, facing, playerId }: Door): MapLoadOptions {
  return { spawnOverride: { tileX, tileY, facing }, keepRuntimeMode: true, goesFirst: playerId }
}

const whereTheyStand = (hero: Actor) => ({ playerId: whose(hero), at: standingOf(hero) })

/** Nobody is on the way out of `scene` any more, and it may be saved there again. */
function stayHere(scene: Scene): void {
  const session = SessionState.get(scene, SaveSessionComponent)
  if (session) session.leaving = false
}

function handOnCamera(scene: Scene, left: Scene): void {
  const play = SessionState.get(left, PlayCameraComponent)
  if (play) SessionState.set(scene, new PlayCameraComponent(play.restK, play.wishK))
}

const rulesOf = (project?: GameProjectData | null) => ({
  gameSystems: effectiveGameSystems(project),
  gameSystemConfig: gameSystemConfigOf(project),
  componentRegistry: effectiveComponentRegistry(project),
})

/** Whoever sat out is back with the others behind a door, and nothing hurts them for a moment. */
function spareWhoRested({ mapEvents }: MapScene, playerIds: readonly string[]): void {
  for (const playerId of playerIds) mapEvents.emit(EngineEvent.PLAYER_BACK, { playerId })
}

/**
 * Flatten `gameSystems[id].config` into the per-system settings bag the
 * scene hands each system's `runtime(ctx)`.
 */
function gameSystemConfigOf(
  projectData?: { gameSystems?: Record<string, { config?: Record<string, unknown> }> } | null,
): Record<string, Record<string, unknown>> {
  const out: Record<string, Record<string, unknown>> = {}
  for (const [id, entry] of Object.entries(projectData?.gameSystems ?? {})) out[id] = entry.config ?? {}
  return out
}
