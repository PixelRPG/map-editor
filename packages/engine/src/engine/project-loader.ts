import { type Color, type EventEmitter, type Engine as ExcaliburEngine, Loader, Logger } from 'excalibur'
import { type GameSaveRecord, GameSaveStateComponent } from '../components/game-save-state.component.ts'
import { PlayCameraComponent, SaveSessionComponent, SpawnOverrideComponent } from '../components/index.ts'
import { effectiveComponentRegistry, effectiveGameSystems } from '../game-systems/registry.ts'
import { GameProjectResource } from '../resource/GameProjectResource.ts'
import { MapScene, type MapSceneOptions } from '../scenes/map.scene.ts'
import type { AudioSettings } from '../services/audio-settings.ts'
import { AudioService, type AudioPlayer, type PlaySoundOptions, soundUrlResolver } from '../services/audio-service.ts'
import { clearColour } from '../services/clear-colour.ts'
import { resolvePlayerCharacter } from '../services/player-character.ts'
import { isRunPaused, pauseRun } from '../services/run-pause.ts'
import { captureSnapshot, restoreSnapshot } from '../services/save-snapshot.ts'
import type { SaveHost, SaveStore } from '../services/save-store.ts'
import { applyRuntimeMode } from '../services/runtime-mode.ts'
import {
  EngineEvent,
  type EngineEventMap,
  EngineStatus,
  type Facing,
  type GameProjectData,
  type ProjectLoadOptions,
} from '../types/index.ts'
import type { SoundEntry } from '../types/data/SoundEntry.ts'
import { ProjectLoadInProgressError } from './project-load-in-progress.error.ts'
import { formatError } from '../utils/format-error.ts'
import { SessionState } from '../utils/session-state.ts'
import { swapInScene } from './scene-swap.ts'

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
}

/** What the loader needs back from the engine that owns it. */
export interface ProjectLoaderHost {
  readonly excalibur: ExcaliburEngine
  readonly events: EventEmitter<EngineEventMap>
  /**
   * Clear colour for maps that declare no `backgroundColor` of their own.
   * The GJS host paints its scratchpad backdrop here because GLArea alpha
   * compositing is unreliable on that stack; the browser host leaves it
   * `Color.Transparent` so the page behind the canvas shows through.
   */
  readonly backdropColor: Color
  setStatus(status: EngineStatus): void
  /** Play state of the CURRENT scene, read before a switch is performed. */
  isRuntimeMode(): boolean
  /** The language a test run shows text in; `undefined` = the project default. */
  playLocale(): string | undefined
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
  /** The person's volume, mute and caption wishes (device config); absent = the defaults. */
  audioSettings?(): AudioSettings | undefined
  /** The saves of the loaded project; absent or `null` = this host cannot save. */
  saveStore?(): SaveStore | null
  /** Whether this peer plays in somebody else's session. */
  isGuest?(): boolean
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
  private audio: AudioService | null = null
  /**
   * What scenes hold as their `AudioPlayer`: it outlives any one service, so a
   * run can end (service disposed, context closed) and the next one start a new
   * service without rebuilding the scene. Silent and not ready while there is none.
   */
  private readonly audioForwarder: AudioPlayer = Object.defineProperties(
    {
      play: (entry: SoundEntry, options?: PlaySoundOptions) => this.audio?.play(entry, options),
      currentMusic: () => this.audio?.currentMusic() ?? null,
      startMusic: (entry: SoundEntry, volume: number | undefined, fadeMs: number) =>
        this.audio?.startMusic(entry, volume, fadeMs),
      stopMusic: (fadeMs: number) => this.audio?.stopMusic(fadeMs),
      holdMusic: (held: boolean) => this.audio?.holdMusic(held),
      cueVisible: () => this.audio?.cueVisible() ?? false,
    },
    { isReady: { get: () => this.audio?.isReady ?? false, enumerable: true } },
  ) as AudioPlayer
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
  /** Set for the duration of a {@link loadProject} — see the guard there. */
  private loadInFlight = false

  constructor(private readonly host: ProjectLoaderHost) {}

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
      await this.runProjectLoad(projectPath, options)
    } finally {
      this.loadInFlight = false
    }
  }

  private async runProjectLoad(projectPath: string, options?: ProjectLoadOptions): Promise<void> {
    this.host.setStatus(EngineStatus.LOADING)
    this.logger.info(`[Engine] Loading project: ${projectPath}`)

    this.startupMapLoad = null
    this.disposeAudio()
    this.resource = new GameProjectResource(projectPath, {
      preloadAllSpriteSets: options?.preloadAllSpriteSets ?? true,
      preloadAllMaps: options?.preloadAllMaps ?? false,
      projectData: options?.projectData,
      mapData: options?.mapData,
    })

    const loader = new Loader([this.resource])
    this.wireLoaderEvents(loader, projectPath, options)

    await this.host.excalibur.start(loader)
    // `start()` resolves when the loader is done; the startup map is
    // loaded from the loader's `afterload` handler, whose promise
    // Excalibur does not await. Await it here so the project is fully on
    // screen — and `currentMapId` truthful — before this returns.
    await this.startupMapLoad
    // Re-apply resolution + viewport after the canvas size is settled
    // (the gjsify widget emits the final size asynchronously).
    try {
      this.host.excalibur.screen.applyResolutionAndViewport()
    } catch {
      // screen not ready yet — ignore
    }
  }

  /**
   * Load a map and switch the active scene to it.
   *
   * `options.spawnOverride` plants a {@link SpawnOverrideComponent} on
   * the NEW scene's session-singleton BEFORE `goToScene`, so
   * `PlayerSystem.resolveSpawnTile` deterministically sees it when the
   * scene initialises — no reliance on event-tick ordering. Used by the
   * teleport flow to position the player at the arrival tile.
   * `options.keepRuntimeMode` carries the play state across the switch
   * (mode markers are per-scene), so a mid-play teleport stays in play,
   * and with it the player's zoom step and the zoom the editor gets back.
   *
   * Re-entering a previously visited map rebuilds the scene from data
   * (no scene instance is reused) — every room starts over. What the
   * run remembers comes along in the save record.
   */
  async loadMap(mapId: string, options?: MapLoadOptions): Promise<void> {
    const resource = this.resource
    if (!resource) {
      throw new Error('Project not loaded')
    }
    // Capture BEFORE the switch — it reads the current scene.
    const carryRuntime = (options?.keepRuntimeMode ?? false) && this.host.isRuntimeMode()

    this.logger.info(`Loading map: ${mapId}`)
    const mapResource = await resource.loadMap(mapId)
    // The playthrough is one memory across rooms: the new scene inherits
    // the old one's record (flags, thing state, players) instead of a fresh one.
    const current = this.host.excalibur.currentScene
    // Mid-run that includes the hero's hit points; a map opened in the editor starts its own run.
    const playerId = this.host.localPlayerId()
    const registry = effectiveComponentRegistry(this.taken)
    const carried = carryRuntime
      ? captureSnapshot(current, registry, playerId)
      : current && SessionState.get(current, GameSaveStateComponent)?.record
    if (!carryRuntime) this.taken = structuredClone(resource.data)
    const scene = new MapScene(mapResource, this.host.events, this.sceneOptions(carried ?? undefined))
    // `initialize` comes when the hero stands on the new map and before its first frame.
    if (carryRuntime && carried) {
      scene.once('initialize', () => restoreSnapshot(scene, carried, registry, playerId))
    }

    // Session-singleton state must be in place BEFORE goToScene so the
    // scene's systems read it during their initialize pass.
    if (options?.spawnOverride) {
      const { tileX, tileY, facing } = options.spawnOverride
      SessionState.set(scene, new SpawnOverrideComponent(tileX, tileY, facing))
    }
    if (carryRuntime) {
      applyRuntimeMode(scene, true)
      const play = SessionState.get(current, PlayCameraComponent)
      if (play) SessionState.set(scene, new PlayCameraComponent(play.editorZoom, play.restK, play.toK))
      if (isRunPaused(current)) pauseRun(scene)
    }

    // Map-declared room colour → GL clear colour. A colour *actor* would
    // go through Excalibur's `Rectangle` Raster (2D-canvas rasterise),
    // which the GJS canvas path doesn't survive — the clear colour is
    // pure GL and also matches the original-game semantic (fill the
    // screen, tiles on top). A map without one falls back, outside a run,
    // to the HOST's backdrop colour, NOT to `Color.Transparent`: Excalibur's
    // `Color.Transparent` is white at alpha 0, so on any host where the
    // canvas cannot composite its alpha (GTK's GLArea) the area around
    // the map clears to opaque WHITE instead of the editor backdrop.
    this._activeMapBackgroundColor = mapResource.mapData.backgroundColor ?? null
    this.host.excalibur.backgroundColor = clearColour(
      this._activeMapBackgroundColor,
      carryRuntime,
      this.host.backdropColor,
    )

    // Re-entry drops the stale scene instance so the room rebuilds fresh
    // from data, and the switch is AWAITED so the engine is actually
    // showing `scene` before `MAP_LOADED` claims it is — see
    // {@link swapInScene} for both contracts and what breaks without them.
    const left = carryRuntime ? SessionState.get(current, SaveSessionComponent) : null
    await swapInScene(this.host.excalibur, mapId, scene)
    if (left) this.handOnSaving(scene, left, mapId !== this.activeMapId)
    // Somebody may have asked while the scenes changed places.
    if (carryRuntime && isRunPaused(current)) pauseRun(scene)
    this.activeMapId = mapId

    this.logger.info(`Map ${mapResource.mapData.name} loaded`)
    this.host.events.emit(EngineEvent.MAP_LOADED, { mapId })
  }

  /** The run goes on in `scene`, and what saving remembers of it. Another map is a reason to save by itself. */
  private handOnSaving(scene: MapScene, left: SaveSessionComponent, isOtherMap: boolean): void {
    const arrived = SessionState.get(scene, SaveSessionComponent)
    if (!arrived) return
    arrived.playTimeMs += left.playTimeMs
    arrived.autosaveDue ||= isOtherMap || left.autosaveDue
  }

  /** Hand `scene` the project as it is now. Not during a run: that keeps what it started with. */
  updateScene(scene: MapScene): void {
    if (!this.resource) return
    this.taken = structuredClone(this.resource.data)
    scene.takeProject(this.sceneOptions())
  }

  /**
   * What a scene needs of the project. The player's sprite-set is
   * resolved at the PROJECT level: character-only sprite-sets (e.g. the
   * scientist) live on the project, not in any map JSON.
   */
  private sceneOptions(saveRecord?: GameSaveRecord): MapSceneOptions {
    const projectData = this.taken
    const playerCharacter = resolvePlayerCharacter(projectData) ?? undefined
    const playerSpriteSet = playerCharacter ? this.resource?.spriteSets.get(playerCharacter.spriteSetId) : undefined
    // Where the project's switched-on game systems become runtime: the
    // effective system list contributes its ECS systems, and the
    // effective component registry gates what the spawn pipeline builds
    // so a component whose system is off stays dormant instead of running.
    return {
      entityLibrary: projectData?.entityLibrary ?? [],
      languages: projectData?.languages,
      flags: projectData?.flags,
      items: projectData?.items,
      routines: projectData?.routines,
      saveRecord,
      locale: this.host.playLocale(),
      localPlayerId: this.host.localPlayerId(),
      saves: this.saveHost(),
      playerCharacter,
      playerSpriteSet,
      gameSystems: effectiveGameSystems(projectData),
      gameSystemConfig: gameSystemConfigOf(projectData),
      componentRegistry: effectiveComponentRegistry(projectData),
      sounds: projectData?.sounds,
      audio: this.audioForwarder,
      reducedMotion: () => this.host.reducedMotion?.() ?? false,
      hud: () => this.resource?.data.ui?.hud,
    }
  }

  private saveHost(): SaveHost | undefined {
    if (!this.taken) return undefined
    const { id: projectId, name: projectName } = this.taken
    return {
      projectId,
      projectName,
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

  /**
   * Decode the project's sound bank now, at load, so no frame ever waits on
   * a decode (it is synchronous in GJS). A bank that fails to load leaves
   * the game silent, never broken.
   */
  async loadAudio(): Promise<void> {
    if (this.audio) return
    const resource = this.resource
    const sounds = this.taken?.sounds
    if (!resource || !sounds || sounds.length === 0 || typeof AudioContext === 'undefined') return
    const service = new AudioService(
      sounds,
      soundUrlResolver(this.host.soundAssetRoot?.(), (path) => resource.resolvePath(path)),
      this.host.audioSettings?.(),
    )
    this.audio = service
    await service.load()
  }

  /** End the sound: tracks stop, decks release, the audio context closes. */
  disposeAudio(): void {
    this.audio?.dispose()
    this.audio = null
  }

  /** The tail of a project load: announce it, then open its startup map. */
  private async openStartupMap(projectPath: string, options?: ProjectLoadOptions): Promise<void> {
    this.logger.info('GameProjectResource loaded successfully')
    this.resource?.debugInfo()
    this.host.events.emit(EngineEvent.PROJECT_LOADED, { projectPath, options })

    const initialMapId = this.resource?.data.startup.initialMapId
    if (initialMapId) {
      await this.loadMap(initialMapId)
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
   */
  teleport(targetMapId: string, targetTileX: number, targetTileY: number, facing?: Facing): void {
    this.loadMap(targetMapId, {
      spawnOverride: { tileX: targetTileX, tileY: targetTileY, facing },
      keepRuntimeMode: true,
    }).catch((err) => {
      this.logger.error(`teleport to "${targetMapId}" failed:`, formatError(err))
      this.host.events.emit(EngineEvent.ERROR, {
        message: `Teleport to "${targetMapId}" failed`,
        cause: err instanceof Error ? err : new Error(String(err)),
      })
    })
  }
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
