import { Color, DisplayMode, Engine as ExcaliburEngine, type EventEmitter, Logger, Vector } from 'excalibur'
import type { Command } from './commands/index.ts'
import {
  type ActiveZone,
  DragIntentComponent,
  type EditorTool,
  type EditorViewFlags,
  GameSaveStateComponent,
  LOCAL_PLAYER_ID,
  PlacementIdComponent,
} from './components/index.ts'
import type { HistoryStep } from './commands/types.ts'
import { CommandHistory } from './engine/command-history.ts'
import { EditOperations } from './engine/edit-operations.ts'
import { type CanvasSpot, EditorCamera, type WayOut } from './engine/editor-camera.ts'
import { EditorSession } from './engine/editor-session.ts'
import type { PlacementOverrides } from './entity/placement-overrides.ts'
import { LayerOperations } from './engine/layer-operations.ts'
import { emptyScene } from './engine/scene-swap.ts'
import { ZoneOperations } from './engine/zone-operations.ts'
import {
  observePointerTile,
  observePointerWorld,
  type PointerTileEvent,
  type PointerWorldEvent,
} from './engine/pointer-observers.ts'
import { OtherMaps } from './engine/other-maps.ts'
import { PlayTogether } from './engine/play-together.ts'
import { type MapLoadOptions, ProjectLoader } from './engine/project-loader.ts'
import { synthesizePointerMoveAtTile } from './engine/pointer-synthesis.ts'
import { RunControl, type RunStart } from './engine/run-control.ts'
import { type RuntimeSnapshot, runtimeSnapshot } from './engine/runtime-snapshot.ts'
import { announceSkinChange, skinKey } from './engine/skin-change.ts'
import { GraphicsRecoveryPlugin } from './engine/graphics-recovery.plugin.ts'
import { RectangleUploadPlugin } from './engine/rectangle-upload.plugin.ts'
import { SpriteEdgePlugin } from './engine/sprite-edge.plugin.ts'
import { ViewModeController } from './engine/view-mode.controller.ts'
import type { GameProjectResource, MissingPicture } from './resource/GameProjectResource.ts'
import type { TerrainAddress } from './resource/terrain.ts'
import type { TileStamp } from './resource/tile-stamp.ts'
import { takeAir } from './play-line/map-air.ts'
import { takeMapSheets } from './play-line/map-sheets.ts'
import { mayChangeProjectNow } from './play-line/led-payload.ts'
import type { MapResource } from './resource/MapResource.ts'
import { MapScene } from './scenes/map.scene.ts'
import { AssistantPresenceController } from './services/assistant-presence.ts'
import { ASSISTANT_PEER_ID } from './sync/awareness.ts'
import { type BrushStops, brushStops } from './services/brush-stops.ts'
import { holdWorld, isWorldHeld } from './services/building-alone.ts'
import { areToolsHere, isPlayedHere, isWorldAlive } from './services/runtime-mode.ts'
import { applyEditorViewMode } from './services/editor-view.ts'
import type { SaveFile } from './format/save-file.ts'
import type { SaveLoadFailure } from './services/save-load.ts'
import type { OpenSaveStore, SaveSlotId, SaveStore } from './services/save-store.ts'
import { attachEditFlash } from './services/attributed-flash.ts'
import { isMapDrawn } from './services/baked-chunks.ts'
import { missedStopsOf } from './services/route-overlay.ts'
import { findPlacementActor } from './services/selection-highlight.ts'
import { wishSave } from './services/save-session.ts'
import { blobShelf, type SoundShelf } from './services/sound-shelf.ts'
import { setPictureSize } from './services/game-picture.ts'
import {
  chosenLocale,
  type PlayerOptions,
  playerOptions,
  setPlayerOptions,
  StoragePlayerOptions,
} from './services/player-options.ts'
import { stepPlayCamera } from './services/play-camera.ts'
import { writeFlag } from './services/flag-write.ts'
import { writeBagItem, writeEquipped, writeGold } from './services/inventory-write.ts'
import { clearColour } from './services/clear-colour.ts'
import { refreshAllTileGraphics } from './services/tile-graphics.manager.ts'
import { refreshWallOverlayFor } from './services/wall-overlay.ts'
import type { ViewportInset } from './services/viewport-inset.ts'
import { type TileContent, whatLiesAt } from './services/what-lies-there.ts'
import { followUiSkin } from './services/scene-skin.ts'
import {
  holdsTouchControl,
  isOnTouchControl,
  noteTouchscreen,
  setTouchHand,
  watchTouch,
} from './services/scene-touch.ts'
import { setLargeLetters } from './services/large-letters.ts'
import { untilNextPicture } from './services/next-picture.ts'
import { steadyClock } from './services/frame-steps.ts'
import { watchKeyTimes } from './services/key-times.ts'
import { watchGamepads } from './services/gamepads.ts'
import { noteClick, noteFinger, noteSeats, watchHands } from './services/keyboard-seen.ts'
import { HeroFollow } from './services/hero-follow.ts'
import { seatPlayers, seatsOf } from './services/seats.ts'
import type { Seat } from './utils/seats.ts'
import { looksOn } from './services/looks-on.ts'
import { livingMaps } from './services/scene-life.ts'
import { areHandsTaken, isMenuOverRun } from './services/menu-state.ts'
import { pauseRun, resumeRun } from './services/run-pause.ts'
import { setCoveredAreas } from './services/covered-areas.ts'
import { setFullScreen } from './services/host-full-screen.ts'
import { setCanQuit } from './services/host-quit.ts'
import { tileHistoryOf } from './services/tile-history.ts'
import { tileUnder } from './services/tile-hit.ts'
import type { UiRect } from './services/ui-anchor.ts'
import { setUiInset, type UiInset } from './services/ui-inset.ts'
import { resolveUiScreen } from './services/ui-screen.ts'
import type { WalkPreview } from './components/walk-preview.component.ts'
import type { WayDraft } from './components/pending-way.component.ts'
import { tapWay, undoWay, type WayTap, wayStart } from './services/way-drawing.ts'
import { walkerIdOf } from './services/route-overlay.ts'
import { PlayCameraComponent } from './components/play-camera.component.ts'
import type { EditHistories } from './utils/edit-histories.ts'
import { EngineBus } from './utils/engine-bus.ts'
import { SessionState } from './utils/session-state.ts'
import {
  applyToClosedMap,
  type AwarenessMessage,
  type DecodedOperation,
  type OwnEdit,
  RemoteCursorRenderer,
} from './sync/index.ts'
import type { FlagValue } from './types/data/EntityDefinition.ts'
import type { SlotId } from './types/data/slots.ts'
import type { EntityDefinition, EntityState, LayerData, LayerPlane, SpriteSetData } from './types/data/index.ts'
import {
  type ArrivalPickRequest,
  EngineEvent,
  type EngineEventMap,
  type HouseVerb,
  type MapCursorAsk,
  EngineStatus,
  type ProjectLoadOptions,
} from './types/index.ts'

// The AI-assistant presence subsystem (cursor/awareness/follow/flash) lives
// in AssistantPresenceController; these constants are defined there and
// re-exported so existing `@pixelrpg/engine` import sites keep working.
export { DEFAULT_ASSISTANT_INFO } from './services/assistant-presence.ts'
export type { MapLoadOptions } from './engine/project-loader.ts'
export type { RunStart } from './engine/run-control.ts'
export { BUILDING_KIND, CANNOT_KIND, SENT_AWAY_KIND } from './play-line/messages.ts'
export type { LookOnProblem, Onlooker } from './play-line/onlooker.ts'
export type { PlayLine } from './play-line/long-messages.ts'
export type { RuntimeSnapshot } from './engine/runtime-snapshot.ts'
export type { PointerTileEvent, PointerWorldEvent } from './engine/pointer-observers.ts'

/**
 * The editor's façade over Excalibur.
 *
 * Every public method here delegates to one collaborator, each of which
 * owns a single slice of engine behaviour:
 *
 * - {@link ProjectLoader} — project + map loading and scene switching
 * - {@link RunControl} — begins and ends a run, from the start or from a save
 * - {@link EditorSession} — the per-scene tool / tile / brush / layer /
 *   selection state on the session-singleton
 * - {@link ViewModeController} — render-only editor view flags
 * - {@link CommandHistory} — the op-log: execute, undo, redo, remote apply
 * - {@link LayerOperations} — layer list + its persisted flags
 * - {@link EditOperations} — programmatic (D-Bus/MCP) map edits
 * - {@link EditorCamera} — where the editor looks: at a thing, at the tiles
 *   of a sheet, at the whole map, always beside the host's chrome
 * - {@link AssistantPresenceController} — the in-process AI collaborator's
 *   cursor, presence and camera follow
 *
 * The façade itself owns only what is genuinely engine-wide: the
 * Excalibur instance, the status field, and the narrowing of Excalibur's
 * current scene to a `MapScene`.
 */
export class Engine {
  public status: EngineStatus = EngineStatus.INITIALIZING
  /** What concerns the whole run is said here; whoever listens hears that and the map on the screen, see {@link EngineBus}. */
  public readonly events = new EngineBus()

  public readonly excalibur: ExcaliburEngine
  private _backdropColor: Color = Color.Transparent
  private readonly logger = Logger.getInstance()

  private readonly assistant: AssistantPresenceController
  private readonly heroFollow: HeroFollow
  private readonly loader: ProjectLoader
  private readonly run: RunControl
  private readonly session: EditorSession
  private readonly viewMode: ViewModeController
  private readonly history: CommandHistory
  private readonly otherMaps: OtherMaps
  private readonly layers: LayerOperations
  private readonly zones: ZoneOperations
  private readonly edits: EditOperations
  private readonly camera: EditorCamera
  /** One run on several devices: lead it for others, or look on. */
  public readonly together: PlayTogether
  /** Unsubscribe for the attributed edit flash; `null` once stopped. */
  private detachEditFlash: (() => void) | null = null

  /** Currently loaded project resource (null until loadProject completes). */
  public get gameProjectResource(): GameProjectResource | null {
    return this.loader.gameProjectResource
  }

  /**
   * Clear colour painted wherever the loaded map declares no
   * `backgroundColor` of its own — i.e. the area around the map — while
   * no run is on (see `clearColour`).
   *
   * Hosts that can composite the canvas's alpha (the browser runtime)
   * leave this at the `Color.Transparent` default and let their own
   * backdrop show through. The GTK host sets its scratchpad colour here
   * instead, because a `Gtk.GLArea` does not reliably keep the alpha
   * channel — and Excalibur's `Color.Transparent` is WHITE at alpha 0,
   * so dropping the alpha turns the surround opaque white.
   */
  public get backdropColor(): Color {
    return this._backdropColor
  }

  public set backdropColor(colour: Color) {
    this._backdropColor = colour
    this.paintClearColour()
  }

  private paintClearColour(): void {
    this.excalibur.backgroundColor = clearColour(
      this.loader.activeMapBackgroundColor,
      this.isPlayedHere(),
      this._backdropColor,
    )
  }

  constructor(canvas: HTMLCanvasElement) {
    this.logger.info('Creating Engine')

    this.excalibur = new ExcaliburEngine({
      canvasElement: canvas,
      // Match the jelly-jumper showcase: skip Excalibur's browser feature
      // detector (it creates its own throwaway canvas whose getContext('webgl')
      // returns null in GJS and would force Canvas2D fallback).
      suppressMinimumBrowserFeatureDetection: true,
      suppressConsoleBootMessage: true,
      suppressPlayButton: true,
      // `FillContainer` — the game resolution tracks the host widget's
      // pixel size, so resizing the GTK widget reveals more (or less)
      // of the world at the same tile pixel size, without distorting
      // the rendered tiles. `FillScreen` would be wrong here — it
      // reads `window.innerWidth/Height`, which don't exist in GJS.
      displayMode: DisplayMode.FillContainer,
      pixelArt: true,
      // 0 keeps tiles seamless; `SpriteEdgePlugin` keeps the frames of a sheet apart.
      uvPadding: 0,
      plugins: [
        new SpriteEdgePlugin(),
        new RectangleUploadPlugin(),
        new GraphicsRecoveryPlugin(
          () => this.excalibur.screen.resolution,
          () => this.events.emit(EngineEvent.GRAPHICS_RESTORED, {}),
        ),
      ],
      // Excalibur's own answer stops the clock and asks for a reload.
      handleContextLost: (event) => {
        // Without this the browser never gives the context back.
        event.preventDefault()
        this.events.emit(EngineEvent.GRAPHICS_LOST, {})
      },
      handleContextRestored: () => {},
      // Fully transparent background so the editor's diagonal-stripe
      // scratchpad backdrop (and any future themed fill) shows through
      // wherever the map doesn't cover the canvas.
      backgroundColor: Color.Transparent,
      enableCanvasTransparency: true,
      enableCanvasContextMenu: true,
    })
    const keys = watchKeyTimes(this.excalibur)
    steadyClock(this.excalibur, () => keys.forget())
    watchTouch(this.excalibur)
    watchHands(this.excalibur)
    watchGamepads(this.excalibur)

    const activeScene = () => this.activeMapScene()
    // The loader host is an object literal, so its getter cannot use
    // `this` to reach the engine.
    const self = this

    this.camera = new EditorCamera(this.excalibur, activeScene, () => this.isPlayedHere())

    // The assistant-presence subsystem reads the active scene + camera from
    // the engine and builds its cursor renderer bound to this engine.
    this.assistant = new AssistantPresenceController({
      host: {
        getActiveScene: activeScene,
        // In a run it belongs to the hero.
        getCamera: () => (this.isPlayedHere() ? null : (this.excalibur.currentScene?.camera ?? null)),
        aimAt: (point) => this.camera.aimAt(point),
        reducedMotion: () => this._reducedMotion,
      },
      createRenderer: (awareness) => new RemoteCursorRenderer(this, awareness),
    })

    this.heroFollow = new HeroFollow(this.excalibur, activeScene, this.assistant, this.events)

    this.loader = new ProjectLoader({
      excalibur: this.excalibur,
      events: this.events,
      get backdropColor(): Color {
        return self._backdropColor
      },
      setStatus: (status) => this.setStatus(status),
      isWorldAlive: () => this.isWorldAlive(),
      playLocale: (languages) => chosenLocale(playerOptions(this.excalibur), languages),
      localPlayerId: () => this._localPlayerId,
      soundAssetRoot: () => this._soundAssetRoot,
      reducedMotion: () => this._reducedMotion,
      byWheel: (zoom, notches) => this.camera.byWheel(zoom, notches),
      audioSettings: () => playerOptions(this.excalibur),
      soundShelf: () => this._soundShelf,
      saveStore: () => this.saveStore,
      isGuest: () => this._isGuest,
      mayGoTo: (mapId) => this.together.mayGoTo(mapId),
    })
    this.run = new RunControl({
      excalibur: this.excalibur,
      events: this.events,
      loader: this.loader,
      activeScene,
      localPlayerId: () => this._localPlayerId,
      project: () => this.gameProjectResource,
      saveStore: () => this.saveStore,
      turned: () => this.paintClearColour(),
      renewed: (edits) => {
        if (edits.length > 0) this.together.projectChanged(edits)
      },
    })
    this.session = new EditorSession(activeScene, this.events)
    this.viewMode = new ViewModeController(this.excalibur, activeScene, this.events)
    this.otherMaps = new OtherMaps({
      excalibur: this.excalibur,
      map: (mapId) => this.gameProjectResource?.getMapResource(mapId),
      currentMapId: () => this.currentMapId,
      isChanging: () => this.loader.isChanging,
      built: (mapId, command, direction) => this.together.builtOn(mapId, command, direction),
    })
    this.history = new CommandHistory(activeScene, this.events, {
      currentMapId: () => this.currentMapId,
      closedMap: (mapId) => {
        this.releaseMap(mapId)
        return this.gameProjectResource?.getMapForData(mapId) ?? null
      },
      on: (map, work) => this.otherMaps.on(map, work),
    })
    this.layers = new LayerOperations(activeScene, (command, origin) => this.executeCommand(command, origin))
    this.zones = new ZoneOperations(activeScene, (command, origin) => this.executeCommand(command, origin))
    this.edits = new EditOperations({
      activeScene,
      session: this.session,
      layers: this.layers,
      assistant: this.assistant,
      events: this.events,
      execute: (command, origin, partOf) => this.history.execute(command, origin, partOf),
    })

    // Smooth camera-follow: ease the camera toward the follow target every
    // frame rather than issuing a fresh `camera.move` tween per cursor
    // update (which fought itself and looked hectic).
    this.excalibur.on('postupdate', (evt: { elapsed?: number; delta?: number }) => {
      this.heroFollow.tick()
      this.assistant.tickCameraFollow(evt.elapsed ?? evt.delta ?? 16)
    })

    this.excalibur.on('preupdate', ({ elapsed }) => this.camera.beforeFrame(elapsed))

    // Edit attribution: an edit that carries an `origin` flashes in that
    // actor's colour. Today only the AI sets one, and only the engine knows its colour.
    this.detachEditFlash = attachEditFlash({
      events: this.events,
      host: { getActiveScene: activeScene, reducedMotion: () => this._reducedMotion },
      colourFor: (origin) => (origin === ASSISTANT_PEER_ID ? this.assistant.colour : null),
    })

    this.together = new PlayTogether({
      excalibur: this.excalibur,
      events: this.events,
      loader: this.loader,
      activeScene,
      project: () => this.gameProjectResource,
      localPlayerId: () => this._localPlayerId,
      drawAgain: (spriteSetId) => {
        if (this.gameProjectResource) this.redrawPictures(this.gameProjectResource, spriteSetId)
      },
      applyLedEdit: (mapId, edit) => this.applyLedEdit(mapId, edit),
      takeLedAir: (mapId, air) => this.takeLedAir(mapId, air),
      takeLedSheets: (mapId, sheets) => this.takeLedSheets(mapId, sheets),
      friendComes: () => this.run.friendComes(),
    })

    // Teleport host wiring: `TeleportSystem` emits the intent (it has no
    // engine reference); the engine — the only owner of scene switching —
    // performs it.
    this.events.on(EngineEvent.TELEPORT_REQUESTED, (door) => this.loader.teleport(door))
    followUiSkin(this.excalibur, this.events, () => this.gameProjectResource)
    this.setPlayerOptions(undefined)
  }

  async initialize(): Promise<void> {
    this.setStatus(EngineStatus.INITIALIZING)
    this.setStatus(EngineStatus.READY)
  }

  async loadProject(projectPath: string, options?: ProjectLoadOptions): Promise<void> {
    await this.loader.loadProject(projectPath, options)
    const data = this.gameProjectResource?.data
    if (!data) return
    this.announcedSkin = skinKey(data)
    setPictureSize(this.excalibur, resolveUiScreen(data.ui?.screen))
  }

  /** Load a map and switch the active scene to it. See {@link ProjectLoader.loadMap}. */
  async loadMap(mapId: string, options?: MapLoadOptions): Promise<void> {
    return this.loader.loadMap(mapId, options)
  }

  /**
   * Id of the map that is live, or `null` before the first
   * {@link loadMap}. `loadProject` already activates the project's
   * startup map, so a host must ask rather than assume it has to load
   * one itself. See {@link ProjectLoader.currentMapId}.
   */
  get currentMapId(): string | null {
    return this.loader.currentMapId
  }

  /** See {@link ProjectLoader.whenSettled}. */
  whenSettled(): Promise<void> | null {
    return this.loader.whenSettled()
  }

  /**
   * Bring the tiles painted on `mapId` into its data and, unless it is on
   * screen or somebody plays on it, forget the engine's own record of them:
   * somebody else is about to change that data. While a map change is under way
   * nothing is forgotten: the scene being built has that record already, and
   * would paint past the data.
   */
  releaseMap(mapId: string): void {
    this.otherMaps.release(mapId)
  }

  /**
   * Do an edit to a map that is not on the screen, one's own or a friend's who builds along. Whoever
   * plays along is told of it. `own` as in {@link CommandHistory.applyRemote}.
   */
  editOtherMap(map: MapResource, mapId: string, edit: DecodedOperation, own: readonly OwnEdit[] = []): void {
    this.otherMaps.edit(map, mapId, edit, own)
  }

  /** Whether an edit of the project of this `kind` counts at once for everybody who plays, see {@link mayChangeProjectNow}. */
  mayChangeProject(kind: string): boolean {
    const scene = this.activeMapScene()
    return !scene || mayChangeProjectNow(scene, kind)
  }

  async start(): Promise<void> {
    this.excalibur.start()
    this.setStatus(EngineStatus.RUNNING)
  }

  async stop(): Promise<void> {
    this.assistant.dispose()
    this.detachEditFlash?.()
    this.detachEditFlash = null
    this.stopOptions?.()
    this.stopOptions = null
    const soundEnds = this.loader.sounds.end()
    this.excalibur.stop()
    this.setStatus(EngineStatus.READY)
    await soundEnds
  }

  /**
   * The end of this engine: a stopped one still listens on the canvas and keeps
   * its scenes and textures. The host's graphics context has to be current.
   */
  dispose(): void {
    void this.stop()
    this.loader.stopped()
    this.together.dispose()
    this.events.clear()
    // The undo stack of the map outlives the engine and leads back to it through the scene.
    emptyScene(this.excalibur.currentScene)
    this.excalibur.dispose()
    // Excalibur's `dispose` leaves its listeners on `document` and `window`: the first
    // holds the whole engine, the second the keyboard, which holds who hears it.
    this.excalibur.browser.clear()
    this.excalibur.input.keyboard.events.clear()
  }

  // ──────────────────────────────────────────────────────────────
  // Editor session state — tool, brushes, layer, selection
  // ──────────────────────────────────────────────────────────────

  /** Set the active editor tool. No-op when no `MapScene` is active yet. */
  setActiveTool(tool: EditorTool): void {
    this.session.activeTool = tool
  }

  getActiveTool(): EditorTool | null {
    return this.session.activeTool
  }

  /** Set the active tile sprite id (global = local index + `firstGid`) — arms a 1×1 stamp. */
  setActiveTile(spriteId: number): void {
    this.session.activeTile = spriteId
  }

  getActiveTile(): number | null {
    return this.session.activeTile
  }

  /**
   * Arm a whole block of tiles as the brush — what a drag across the
   * palette sheet picks. Every id is global (local index + `firstGid`).
   * A 1×1 stamp is exactly {@link setActiveTile}.
   */
  setActiveStamp(stamp: TileStamp): void {
    this.session.activeStamp = stamp
  }

  getActiveStamp(): TileStamp | null {
    return this.session.activeStamp
  }

  /** Whether what is in the hand stops the hero where it is laid; `null` with an empty hand. */
  getBrushStops(): BrushStops | null {
    const scene = this.activeMapScene()
    return scene ? brushStops(scene) : null
  }

  /**
   * Arm a terrain brush — "the next stroke lays Path". `null` disarms.
   * Mutually exclusive with the tile brush: this clears it, and
   * {@link setActiveTile} / {@link setActiveStamp} clear the terrain.
   *
   * The tool stays whatever it is; a terrain is what is painted, not a
   * sixth tool (TERRAIN.md §6.2).
   */
  setActiveTerrain(address: TerrainAddress | null): void {
    this.session.activeTerrain = address
  }

  getActiveTerrain(): TerrainAddress | null {
    return this.session.activeTerrain
  }

  /** Set the "object brush" — the entity id the `'object'` tool stamps. `null` clears it. */
  setObjectBrush(defId: string | null): void {
    this.session.objectBrush = defId
  }

  /**
   * Let the tools work on zones: Paint and Fill draw `zoneId`, or nothing
   * while it is `null`. `null` for the whole ends it, and so does arming a
   * tile, a terrain or a thing. Kept with the open map, never saved or sent.
   */
  setActiveZone(zone: ActiveZone | null): void {
    this.session.activeZone = zone
  }

  getActiveZone(): ActiveZone | null {
    return this.session.activeZone
  }

  /** Called at once and on every change, also when Pick or a delete made it. */
  onActiveZoneChanged(cb: (zone: ActiveZone | null) => void): () => void {
    return this.session.onActiveZoneChanged(cb)
  }

  /** Make an empty zone on the open map — see {@link ZoneOperations.add}. */
  addZone(name: string): string | null {
    return this.zones.add(name)
  }

  /** Rename a zone or change its music or mood — see {@link ZoneOperations.edit}. */
  editZone(zoneId: string, change: Parameters<ZoneOperations['edit']>[1]): boolean {
    return this.zones.edit(zoneId, change)
  }

  /** Delete a zone — see {@link ZoneOperations.remove}. */
  removeZone(zoneId: string): boolean {
    return this.zones.remove(zoneId)
  }

  /** Set the active layer for tile painting. Matches a `LayerData.id`. */
  setActiveLayer(layerId: string): void {
    this.session.activeLayer = layerId
  }

  getActiveLayer(): string | null {
    return this.session.activeLayer
  }

  /** Replace the placement selection; an empty array means "nothing selected". */
  setSelectedPlacements(placementIds: readonly string[]): void {
    this.session.selectedPlacements = placementIds
  }

  /** Current placement-selection. Empty array when no selection. */
  getSelectedPlacements(): string[] {
    return this.session.selectedPlacements
  }

  /**
   * Arm `placementId` for a one-shot move: the next select-tool tap
   * relocates it to the tapped tile instead of changing the selection.
   * `null` disarms.
   *
   * The tap itself does not perform the move — the system emits
   * `PLACEMENT_MOVE_REQUESTED` and the host answers with
   * {@link movePlacement}, so the layer guard lives in one place.
   */
  armPlacementMove(placementId: string | null): void {
    this.session.pendingPlacementMove = placementId
  }

  /** Do something with the marked house, see {@link HouseVerb}; `false` where nothing comes of it. */
  askOfHouse(verb: HouseVerb): boolean {
    let isDone = false
    const done = () => {
      isDone = true
    }
    this.mapEvents?.emit(EngineEvent.HOUSE_ASKED, { verb, done })
    return isDone
  }

  /**
   * Draw the round of `placementId`: until `null` ends it, every tap on the
   * canvas is a stop and reaches no tool. The system emits
   * `ROUND_STOP_REQUESTED` and the host answers with {@link tapRoundStop}.
   */
  armRoundStops(placementId: string | null): void {
    this.session.pendingStops = placementId
  }

  /**
   * Draw the way of a walk on the active map: until `null` ends it, every tap
   * on the canvas goes on to that tile and reaches no tool. The system emits
   * `WAY_TILE_REQUESTED` and the host answers with {@link tapWay}. Nothing is
   * written: the host reads the steps at the end and stores them.
   */
  armWay(draft: WayDraft | null): void {
    this.session.pendingWay = draft
  }

  /** The way that is being drawn, or `null`. */
  getPendingWay(): WayDraft | null {
    return this.session.pendingWay
  }

  /** Who walks the way that is being drawn, if it is somebody on this map. */
  getPendingWalker(): string | null {
    const draft = this.session.pendingWay
    return draft && walkerIdOf(draft.preview)
  }

  /** Go on to `(x, y)`; says what came of it, `null` when nothing is being drawn. */
  tapWay(x: number, y: number): WayTap | null {
    const scene = this.activeMapScene()
    const draft = this.session.pendingWay
    if (!scene || !draft) return null
    const { draft: next, did } = tapWay(scene, scene.mapResource, draft, { tileX: x, tileY: y })
    if (next !== draft) this.session.pendingWay = next
    return did
  }

  /** Take the last piece of the way back; `false` when there is none. */
  undoWay(): boolean {
    const draft = this.session.pendingWay
    const next = draft && this.shortenedWay(draft)
    if (next) this.session.pendingWay = next
    return !!next
  }

  /** Whether {@link undoWay} has something to take back. */
  canUndoWay(): boolean {
    const draft = this.session.pendingWay
    return !!draft && this.shortenedWay(draft) !== null
  }

  /** The draft one step back. Without a start nothing is on the map, and nothing goes away unseen. */
  private shortenedWay(draft: WayDraft): WayDraft | null {
    return draft.before.length > 0 || this.hasWayStart() ? undoWay(draft) : null
  }

  /** Whether the way that is being drawn has a start: placed on the map, or tapped. */
  hasWayStart(): boolean {
    const scene = this.activeMapScene()
    const draft = this.session.pendingWay
    return !!scene && !!draft && wayStart(scene, scene.mapResource, draft) !== null
  }

  /** How many stops of `placementId`'s round it does not get to; they are the ones with a cross. */
  missedStopCount(placementId: string): number {
    const scene = this.activeMapScene()
    const target = scene && findPlacementActor(scene, placementId)
    return target ? missedStopsOf(scene, scene.mapResource, target, placementId).size : 0
  }

  /** Whether a thing or a house is being dragged right now. */
  isDraggingThing(): boolean {
    const scene = this.activeMapScene()
    return !!scene && SessionState.get(scene, DragIntentComponent)?.intent === 'move'
  }

  /** Put what is being dragged back where it was; `false` when there is none. */
  putThingBack(): boolean {
    if (!this.isDraggingThing()) return false
    this.mapEvents?.emit(EngineEvent.PLACEMENT_PUT_BACK_REQUESTED, {})
    return true
  }

  /** Which placement is armed for a one-shot move, or `null`. */
  getPendingPlacementMove(): string | null {
    return this.session.pendingPlacementMove
  }

  /**
   * Put the ACTIVE map into pick mode for `request`: the next tap
   * anywhere on the canvas names the tile the hero arrives at and
   * reaches no tool at all. `null` disarms.
   *
   * Call this only once the target map is the active scene — the arming
   * lives on that scene's session state, so leaving the map cancels the
   * pick instead of carrying it to the next one.
   *
   * The tap itself writes nothing: the system emits
   * `ARRIVAL_PICK_REQUESTED` and the host answers, because what gets the
   * tile is usually on another map, or in a routine or an item, and only
   * the host can go back there.
   */
  armArrivalPick(request: ArrivalPickRequest | null): void {
    this.session.pendingArrivalPick = request
  }

  /**
   * Draw the way of the walk whose card is open, from where its walker is
   * placed; `null` draws none. Only while `preview.ownerId` is the selection.
   */
  previewWalk(preview: WalkPreview | null): void {
    this.session.walkPreview = preview
  }

  /** See {@link EditorCamera.goTo}. */
  goToPlacement(placementId: string): boolean {
    return this.camera.goTo(placementId, this._reducedMotion)
  }

  /** Point at the tiles of a sheet, see {@link EditorCamera.showTilesOf}. */
  showTilesOf(spriteSetId: string): string | null {
    return this.camera.showTilesOf(spriteSetId, this._reducedMotion)
  }

  /** Look at a placement of the map that just opened, see {@link EditorCamera.openAt}. */
  openAtPlacement(placementId: string): boolean {
    return this.camera.openAt(placementId)
  }

  /** Look at a spot of the map that just opened, see {@link EditorCamera.openAtSpot}. */
  openAtSpot(spot: CanvasSpot, covers?: () => boolean): boolean {
    return this.camera.openAtSpot(spot, this._reducedMotion, covers)
  }

  /** Look at a spot of the map before anybody sees it, see {@link EditorCamera.lookAtSpot}. */
  lookAtSpot(spot: CanvasSpot): boolean {
    return this.camera.lookAtSpot(spot)
  }

  /** Whether the last frame showed the open map as it is, see {@link isMapDrawn}. */
  isMapDrawn(): boolean {
    const scene = this.activeMapScene()
    return scene !== null && isMapDrawn(scene)
  }

  /** The page around the map, see {@link EditorCamera.setWayOut}. */
  setWayOut(way: WayOut | null): void {
    this.camera.setWayOut(way)
  }

  /** See {@link EditorCamera.borderOut}. */
  borderOut(): number | null {
    return this.camera.borderOut()
  }

  /** So many steps nearer, or farther below 0, see {@link EditorCamera.stepZoom}. */
  stepZoom(steps: number, held = false): void {
    this.camera.stepZoom(steps, held)
  }

  /** See {@link EditorCamera.swallowWheel}. */
  swallowWheel(): void {
    this.camera.swallowWheel()
  }

  /** Bring a placement out from behind the chrome, see {@link EditorCamera.uncover}. */
  uncoverPlacement(placementId: string): (() => void) | null {
    return this.camera.uncover(placementId)
  }

  /** A key for the tile cursor of the open map, see {@link EditorCamera.moveCursor}. */
  mapCursor(key: MapCursorAsk): { x: number; y: number } | null {
    return this.camera.moveCursor(key)
  }

  /** The topmost picture and thing on a tile of the open map, `null` without a map. */
  whatLiesAt(x: number, y: number): TileContent | null {
    const scene = this.activeMapScene()
    return scene ? whatLiesAt(scene, { x, y }) : null
  }

  /** Show the whole map, see {@link EditorCamera.frameMap}. */
  frameMap(): boolean {
    return this.camera.frameMap()
  }

  /** Look at the open map in its own size, see {@link EditorCamera.resetZoom}. */
  resetZoom(): void {
    this.camera.resetZoom()
  }

  /** Which canvas edges the host's chrome covers, see {@link EditorCamera.setInset}. */
  setViewportInset(inset: Partial<ViewportInset> | null | undefined): void {
    this.camera.setInset(inset)
  }

  /**
   * Declare which edges of the canvas in-game UI such as the dialogue box
   * stays clear of: what host chrome draws over (the phone sheet) and the
   * device's safe area. The on-screen controls are the engine's own and are
   * not part of it. Host state: never rides the op-log.
   */
  setUiInset(inset: Partial<UiInset> | null | undefined): void {
    setUiInset(this.excalibur, inset)
  }

  /**
   * Declare the parts of the canvas the host draws over without covering a
   * whole edge, such as a toolbar in a corner, in CSS pixels of the canvas.
   * HUD slots, captions and the on-screen buttons keep off them. Each call
   * replaces the last one. Host state like {@link setUiInset}.
   */
  setCoveredAreas(rects: readonly UiRect[]): void {
    setCoveredAreas(this.excalibur, rects)
  }

  /**
   * Say that the host ends the run when it hears `QUIT_REQUESTED`. The pause
   * menu offers to quit only then; a page in a browser has nowhere to go to.
   */
  setCanQuit(canQuit: boolean): void {
    setCanQuit(this.excalibur, canQuit)
  }

  /**
   * Say whether the game fills the whole screen, each time that changes. The
   * pause menu has a row for it then, and `FULL_SCREEN_REQUESTED` asks the host.
   * `undefined`, as before the first call: nobody can change it here, and there is no row.
   */
  setFullScreen(isOn: boolean | undefined): void {
    setFullScreen(this.excalibur, isOn)
  }

  // ──────────────────────────────────────────────────────────────
  // Commands — the op-log every mutation flows through
  // ──────────────────────────────────────────────────────────────

  /**
   * Execute a {@link Command} and push it onto the undo stack — see
   * {@link CommandHistory.execute}. No-op without an active `MapScene`.
   *
   * `origin` attributes the mutation to an actor other than the local
   * user; pass {@link ASSISTANT_PEER_ID} for AI-collaborator edits
   * driven via Control/MCP. Deliberately a per-call parameter rather
   * than a stored "current actor" flag, so it cannot leak across async
   * boundaries. `partOf` is the step just made that `command` belongs to:
   * one undo takes both back. `false` where no map is open.
   */
  executeCommand(command: Command, origin?: string, partOf?: Command): boolean {
    return this.history.execute(command, origin, partOf)
  }

  /**
   * Do an edit of the device that leads the run this one shows, to the copy of that map
   * here. One that is not on the screen is changed in its data, and loaded for it first.
   */
  private applyLedEdit(mapId: string, edit: DecodedOperation): void | Promise<void> {
    if (mapId === this.currentMapId) return this.history.applyRemote(edit)
    return this.mapToChange(mapId).then((map) => {
      this.releaseMap(mapId)
      applyToClosedMap(map, edit)
    })
  }

  /** The leader gave a map other music or another mood. */
  private async takeLedAir(mapId: string, air: unknown): Promise<void> {
    takeAir((await this.mapToChange(mapId)).mapData, air)
    this.sayAir(mapId)
  }

  /** The leader gave a map other sheets to draw from. */
  private async takeLedSheets(mapId: string, sheets: unknown): Promise<void> {
    takeMapSheets(await this.mapToChange(mapId), sheets)
  }

  private async mapToChange(mapId: string): Promise<MapResource> {
    const resource = this.gameProjectResource
    if (!resource?.data.maps.some(({ id }) => id === mapId)) throw new Error(`No map "${mapId}" to change`)
    return resource.loadMap(mapId)
  }

  /** The host gave a map other music or another mood: heard and seen at once in a run, here and at everybody who plays along. */
  mapAirChanged(mapId: string): void {
    const map = this.gameProjectResource?.maps.get(mapId)?.mapData
    if (!map) return
    this.together.airChanged(map)
    this.sayAir(mapId)
  }

  /** The host gave a map another sheet to draw from, or took one away: whoever plays along needs it before the next stroke. */
  mapSheetsChanged(mapId: string): void {
    const map = this.gameProjectResource?.maps.get(mapId)?.mapData
    if (map) this.together.mapSheetsChanged(map)
  }

  private sayAir(mapId: string): void {
    for (const scene of livingMaps(this.excalibur)) {
      if (scene instanceof MapScene && scene.mapResource.mapData.id === mapId)
        scene.mapEvents.emit(EngineEvent.MAP_AIR_CHANGED, {})
    }
  }

  /** Do an edit received from a peer — see {@link CommandHistory.applyRemote}. */
  applyRemote(edit: DecodedOperation, own?: readonly OwnEdit[]): void {
    this.history.applyRemote(edit, own)
  }

  /** Revert the most recent command; peers mirror it. `origin` as in {@link executeCommand}. */
  undo(origin?: string): boolean {
    return this.history.undo(origin)
  }

  /** Re-apply the next command in the stack; peers follow. */
  redo(origin?: string): boolean {
    return this.history.redo(origin)
  }

  /**
   * {@link undo} / {@link redo} by the person at this screen: also points at
   * what changed. Peers and the assistant use the plain methods, which never
   * move the camera. Returns what came of it, or `null` if there was no step.
   */
  stepByHand(direction: 'undo' | 'redo'): HistoryStep | null {
    const step = this.history.step(direction === 'undo' ? 'revert' : 'redo')
    if (step?.changed) this.camera.showStep(step.command, this._reducedMotion)
    return step
  }

  /** Point at what `command` changed on the map that is open. */
  pointAt(command: Command): void {
    this.camera.showStep(command, this._reducedMotion)
  }

  /** The command an undo or redo would act on now. */
  nextStep(direction: 'undo' | 'redo'): Command | null {
    return this.history.next(direction)
  }

  /** See {@link CommandHistory.keepIn}. */
  setEditHistories(histories: EditHistories): void {
    this.history.keepIn(histories)
  }

  /** See {@link CommandHistory.joinNewest}. */
  joinNewestStep(mapId: string, command: Command): void {
    this.history.joinNewest(mapId, command)
  }

  canUndo(): boolean {
    return this.history.canUndo()
  }

  canRedo(): boolean {
    return this.history.canRedo()
  }

  // ──────────────────────────────────────────────────────────────
  // Programmatic edits — the headless equivalent of a pointer click
  // ──────────────────────────────────────────────────────────────

  /**
   * Paint (or erase) a tile — see {@link EditOperations.paintTile} for
   * the refusal reasons. `layerId` null → the active layer; `spriteId`
   * omitted → the active tile, `0`/`null` → erase.
   */
  paintTileAt(
    layerId: string | null,
    tileX: number,
    tileY: number,
    spriteId?: number | null,
    origin?: string,
  ): boolean {
    return this.edits.paintTile({ layerId, tileX, tileY, spriteId, origin })
  }

  /** Bucket-fill from `(tileX, tileY)` as one atomic command — see {@link EditOperations.fillTile}. */
  fillTileAt(layerId: string | null, tileX: number, tileY: number, spriteId?: number | null, origin?: string): boolean {
    return this.edits.fillTile({ layerId, tileX, tileY, spriteId, origin })
  }

  /**
   * Paint a terrain brush at `(tileX, tileY)` — the footprint plus the
   * neighbours it reshapes, as one command. See
   * {@link EditOperations.paintTerrain}.
   */
  paintTerrainAt(
    layerId: string | null,
    tileX: number,
    tileY: number,
    spriteSetId: string,
    terrainId: string,
    origin?: string,
  ): boolean {
    return this.edits.paintTerrain({ layerId, tileX, tileY, spriteSetId, terrainId, origin })
  }

  /**
   * Stamp a library object on the active map, returning the new
   * placement's id — see {@link EditOperations.placeObject}.
   */
  placeObjectAt(defId: string, layerId: string | null, tileX: number, tileY: number, origin?: string): string | null {
    return this.edits.placeObject({ defId, layerId, tileX, tileY, origin })
  }

  /**
   * Stamp an object that carries its own definition instead of a library
   * reference, returning the new placement's id — see
   * {@link EditOperations.placeObject}.
   */
  placeInlineObjectAt(
    inline: EntityDefinition,
    layerId: string | null,
    tileX: number,
    tileY: number,
    origin?: string,
  ): string | null {
    return this.edits.placeObject({ defId: null, inline, layerId, tileX, tileY, origin })
  }

  /** Remove an object placement by id — see {@link EditOperations.removeObject}. */
  removeObject(placementId: string, origin?: string): boolean {
    return this.edits.removeObject(placementId, origin)
  }

  /**
   * Duplicate a placement onto a neighbouring tile, returning the copy's
   * id — see {@link EditOperations.duplicatePlacement}.
   */
  duplicatePlacement(placementId: string, origin?: string): string | null {
    return this.edits.duplicatePlacement(placementId, origin)
  }

  /** Move a placement to another tile — see {@link EditOperations.movePlacement}. */
  movePlacement(placementId: string, tileX: number, tileY: number, origin?: string): boolean {
    return this.edits.movePlacement(placementId, tileX, tileY, origin)
  }

  /** Set or take away one stop of a round — see {@link EditOperations.tapRoundStop}. */
  tapRoundStop(placementId: string, tileX: number, tileY: number, origin?: string): boolean {
    return this.edits.tapRoundStop(placementId, tileX, tileY, origin)
  }

  /**
   * Replace one placement's per-instance overrides — see
   * {@link EditOperations.setPlacementOverrides}.
   */
  setPlacementOverrides(
    placementId: string,
    overrides: PlacementOverrides | undefined,
    origin?: string,
    states?: readonly EntityState[],
  ): boolean {
    return this.edits.setPlacementOverrides(placementId, overrides, origin, states)
  }

  // ──────────────────────────────────────────────────────────────
  // AI assistant — in-process virtual collaborator presence/cursor
  // (see docs/concepts/ai-collaborator.md)
  // ──────────────────────────────────────────────────────────────

  /**
   * Show (or move) the AI assistant's cursor at tile `(tileX, tileY)` on the
   * active map. Returns `false` if paused or no map/scene is active.
   */
  setAssistantCursor(tileX: number, tileY: number): boolean {
    return this.assistant.setCursor(tileX, tileY)
  }

  /** Update the AI assistant's display name + colour (re-announced immediately). */
  setAssistantInfo(displayName: string, color: string): void {
    this.assistant.setInfo(displayName, color)
  }

  /** Remove the AI assistant's cursor/presence from the canvas. */
  hideAssistant(): void {
    this.assistant.hide()
  }

  /**
   * Wire (or clear with `null`) a relay that forwards the assistant's
   * awareness frames to remote peers — set by the app to the active
   * `CollabSession`'s awareness so networked humans see the AI's cursor.
   */
  setAssistantFrameRelay(relay: ((message: AwarenessMessage) => void) | null): void {
    this.assistant.setFrameRelay(relay)
  }

  /** Whether the assistant is currently present (cursor/info set, not hidden). */
  isAssistantActive(): boolean {
    return this.assistant.isActive()
  }

  /** Whether the user has paused the assistant. */
  isAssistantPaused(): boolean {
    return this.assistant.isPaused()
  }

  /** Pause/resume the assistant. While paused, its cursor + paints are rejected. */
  setAssistantPaused(paused: boolean): void {
    this.assistant.setPaused(paused)
  }

  /** Toggle camera-follow of the assistant cursor (off by default). */
  setFollowAssistant(follow: boolean): void {
    this.assistant.setFollow(follow)
  }

  /**
   * Set the smooth camera-follow target to world point `(x, y)`. Follows ANY
   * collaborator (human peer or the AI) the user selected in the participants
   * toolbar — the camera eases toward it on each post-update.
   */
  panCameraTo(worldX: number, worldY: number): void {
    this.assistant.panCameraTo(worldX, worldY)
  }

  /** While somebody builds in a run: keep the hero of that friend in view, `null` for nobody any more. */
  followHero(playerId: string | null): void {
    this.heroFollow.follow(playerId)
  }

  /** Stop following — the camera stays where it is and responds to the user again. */
  stopCameraFollow(): void {
    this.assistant.stopCameraFollow()
  }

  // ──────────────────────────────────────────────────────────────
  // Layers
  // ──────────────────────────────────────────────────────────────

  /** Toggle a layer's `visible` flag through the op-log — see {@link LayerOperations.setVisible}. */
  setLayerVisible(layerId: string, visible: boolean): boolean {
    return this.layers.setVisible(layerId, visible)
  }

  /** Toggle a layer's `locked` flag — same routing as {@link setLayerVisible}; padlocks sync. */
  setLayerLocked(layerId: string, locked: boolean): boolean {
    return this.layers.setLocked(layerId, locked)
  }

  /** The ids a new layer must not get: also a removed one can come back by Undo, with what was painted on it. */
  usedLayerIds(): ReadonlySet<string> {
    const map = this.activeMapScene()?.mapResource?.mapData
    return new Set(map ? [...map.layers.map(({ id }) => id), ...tileHistoryOf(map).layerIds()] : [])
  }

  /** Append a fully built layer to the active map through the op-log. */
  addLayer(layer: LayerData, origin?: string): boolean {
    return this.layers.add(layer, origin)
  }

  /** Rename a layer through the op-log — see {@link LayerOperations.rename}. */
  renameLayer(layerId: string, name: string, origin?: string): boolean {
    return this.layers.rename(layerId, name, origin)
  }

  /** Duplicate a layer with its tiles + placements — see {@link LayerOperations.duplicate}. */
  duplicateLayer(layerId: string, copy: Pick<LayerData, 'id' | 'name'>, origin?: string): boolean {
    return this.layers.duplicate(layerId, copy, origin)
  }

  /** Delete a layer with everything on it — see {@link LayerOperations.remove}. */
  removeLayer(layerId: string, origin?: string): boolean {
    return this.layers.remove(layerId, origin)
  }

  /** Move a layer inside `MapData.layers` — see {@link LayerOperations.reorder}. */
  reorderLayer(layerId: string, index: number, origin?: string): boolean {
    return this.layers.reorder(layerId, index, origin)
  }

  /** Move a layer to another plane (and optionally a list position) — see {@link LayerOperations.setPlane}. */
  setLayerPlane(layerId: string, plane: LayerPlane, index?: number, origin?: string): boolean {
    return this.layers.setPlane(layerId, plane, index, origin)
  }

  /** Read the `locked` flag on a layer. `false` for an unknown id / no scene. */
  isLayerLocked(layerId: string): boolean {
    return this.layers.isLocked(layerId)
  }

  /**
   * Whether a brush stroke is being drawn right now. Its tiles are on the
   * canvas but may still be taken back (a second finger), so a save waits,
   * or calls {@link finishStroke}.
   */
  isStroking(): boolean {
    const scene = this.activeMapScene()
    return scene !== null && SessionState.get(scene, DragIntentComponent)?.intent === 'stroke'
  }

  /** Make the stroke being drawn an undo step now. With `goOn` the finger draws on, as the next one. */
  finishStroke(goOn = false): void {
    this.history.finishStroke(goOn)
  }

  // ──────────────────────────────────────────────────────────────
  // View flags + runtime mode
  // ──────────────────────────────────────────────────────────────

  /** Toggle the debug grid lines. Independent of {@link setDimInactiveLayers}. */
  setShowGrid(showGrid: boolean): void {
    this.viewMode.update({ showGrid })
  }

  /**
   * Dim non-active-layer sprites + placements so the active layer is the
   * dominant signal. Follows {@link setActiveLayer} automatically.
   */
  setDimInactiveLayers(dimInactiveLayers: boolean): void {
    this.viewMode.update({ dimInactiveLayers })
  }

  /**
   * Globally show / hide object placements — the Layers page's "Objects"
   * toggle. A placement renders only when its layer is visible AND
   * objects are globally visible. Pure view state, never persisted.
   */
  setObjectsVisible(objectsVisible: boolean): void {
    this.viewMode.update({ objectsVisible })
  }

  /**
   * Hatch every blocking tile shape on the map — the map half of
   * "Show walls", the same overlay the tileset sheet and the palette
   * draw. Pure view state, never persisted.
   */
  setShowWalls(showWalls: boolean): void {
    this.viewMode.update({ showWalls })
  }

  /** In a run that is built in, show the map as the game begins and not as the world is by now. Pure view state. */
  setShowBeginning(showBeginning: boolean): void {
    this.viewMode.update({ showBeginning })
  }

  /** Read the view flags from the active scene (defaults without one). */
  getEditorViewFlags(): EditorViewFlags {
    return this.viewMode.getFlags()
  }

  /** Toggle between editor and runtime mode on the active map, see {@link RunControl.setOn}. */
  setRuntimeMode(active: boolean, start?: RunStart): void {
    this.run.setOn(active, start)
  }

  /** Take the tools into the run that is on, or put them away and play again, see {@link RunControl.build}. */
  buildInRun(isBuilding: boolean): void {
    this.run.build(isBuilding)
  }

  /** Whether the run that is on is over, or still at its title page, see {@link RunControl.isOver}. */
  isRunOver(): boolean {
    return this.run.isOver
  }

  /** Whether that map can be opened in the run that is on with friends in it: one that was made since, none of them has. */
  isMapOfRun(mapId: string): boolean {
    return this.loader.isMapOfRun(mapId)
  }

  /** See {@link RunControl.whenMapIsFree}. */
  whenMapIsFree(): Promise<void> | null {
    return this.run.whenMapIsFree()
  }

  /** See {@link RunControl.friendsLeft}. */
  friendsLeft(): void {
    this.run.friendsLeft()
  }

  /** Hold the world somebody builds alone in, or let it go on. Answers whether it is held now. */
  holdWorld(isHeld: boolean): boolean {
    const scene = this.activeMapScene()
    return scene !== null && holdWorld(scene, isHeld)
  }

  /** Whether whoever builds holds the world: nothing moves by itself then. */
  isWorldHeld(): boolean {
    const scene = this.activeMapScene()
    return scene !== null && isWorldHeld(scene)
  }

  /**
   * Let the run stand still, with its pause window. A host calls it when the
   * player is no longer there. `false` where there is no run, or it does already.
   * In a run another device leads it opens the menu of whoever is here, and the run goes on.
   */
  pauseRun(): boolean {
    const scene = this.activeMapScene()
    if (!scene || !looksOn(scene)) return scene !== null && pauseRun(scene)
    if (isMenuOverRun(scene)) return false
    this.mapEvents?.emit(EngineEvent.MENU_REQUESTED, {})
    return isMenuOverRun(scene)
  }

  /**
   * The player goes and may not come back: a host calls it before the page is
   * hidden or closed, and the run saves by itself if it is a moment to come back to.
   */
  saveOnLeaving(): void {
    this.mapEvents?.emit(EngineEvent.PLAYER_LEAVES, {})
  }

  /** Let a paused run go on where it stood; `false` when none is paused. A menu over a run another device leads closes. */
  resumeRun(): boolean {
    const scene = this.activeMapScene()
    if (!scene || !isMenuOverRun(scene)) return scene !== null && resumeRun(scene)
    this.mapEvents?.emit(EngineEvent.MENU_REQUESTED, {})
    return true
  }

  /** One step back in the open menu, as its cancel key does: to the page below, or on with the run. */
  leaveMenu(): void {
    this.mapEvents?.emit(EngineEvent.MENU_LEAVE_REQUESTED, {})
  }

  /** Whether it is paused, or a menu is open over it. */
  private isPaused(): boolean {
    const scene = this.activeMapScene()
    return scene !== null && areHandsTaken(scene)
  }

  /** Ask to skip the running scene, as a tap on the Skip control does. Nothing in a pause. */
  skipScene(): void {
    if (this.isPaused()) return
    this.mapEvents?.emit(EngineEvent.SKIP_REQUESTED, {})
  }

  /** Back out of the open question, when it has a way out; nothing otherwise, and nothing in a pause. */
  leaveQuestion(): void {
    if (this.isPaused()) return
    this.mapEvents?.emit(EngineEvent.ASK_LEAVE_REQUESTED, {})
  }

  /** The skin last announced — see {@link announceSkinChange}. */
  private announcedSkin = ''

  /**
   * The host changed the project it handed over (`ProjectLoadOptions.projectData`),
   * here or for a peer. The map being edited follows at once. A run in
   * progress takes the people and things, the look and the picture size, and
   * keeps the rest as it started.
   */
  projectChanged(): void {
    const data = this.gameProjectResource?.data
    if (!data) return
    this.run.projectChanged()
    this.announcedSkin = announceSkinChange(data, this.events, this.announcedSkin)
    setPictureSize(this.excalibur, resolveUiScreen(data.ui?.screen))
  }

  /** See {@link GameProjectResource.missingPictures}. The engine loads its own copy of every picture. */
  missingPictures(): MissingPicture[] {
    return this.gameProjectResource?.missingPictures() ?? []
  }

  /** Load the missing pictures again and draw what they were missing from. Answers whether one is back. */
  async retryMissingPictures(): Promise<boolean> {
    const resource = this.gameProjectResource
    if (!resource || !(await resource.retryMissingPictures())) return false
    this.redrawPictures(resource)
    return true
  }

  /** Take the sounds in whose files came after the project was opened. */
  loadMissingSounds(): Promise<void> {
    return this.loader.sounds.loadMissing()
  }

  private syncingSheets?: Promise<void>

  /**
   * The host added a sprite set to the project it handed over, or took one
   * out: load it and draw what was waiting for it. One call after the other,
   * so a set is never loaded twice. `id` is the project's name
   * for one sheet (its file can have another) and `latest` answers what the host
   * knows about it: how large its pictures stand is followed at once, by a hero who
   * is already walking only in the next run. It is asked whenever that is
   * needed, for the sheet can change while its picture is read.
   */
  spriteSetsChanged(id?: string, latest: () => SpriteSetData | undefined = () => undefined): Promise<void> {
    // At once: whoever looks like it may be said next.
    if (id !== undefined) this.together.sheetChanged(id, latest)
    this.syncingSheets = (this.syncingSheets ?? Promise.resolve()).then(async () => {
      const resource = this.gameProjectResource
      if (!resource) return
      const synced = await resource.syncSpriteSets()
      const changed = latest()
      const sheet = changed && id !== undefined ? resource.spriteSets.get(id) : undefined
      // What is cut out, not what it says: that can have come from the host already, with a wall.
      const isGrown = sheet && Object.keys(sheet.sprites).length !== changed?.sprites.length
      const resized = isGrown
        ? await sheet.takePictures(() => latest() ?? sheet.data)
        : sheet?.takeSize(changed?.worldHeight)
      const movesNow = latest()?.sprites
      const movesOtherwise = sheet && movesNow ? sheet.takeMovement(movesNow) : false
      // Asked once more: a hand can have been put right while the picture was read.
      const now = latest()
      const hasOtherPoints = now && sheet ? sheet.takePoints(now.points) : false
      if ((!synced && !resized && !movesOtherwise && !hasOtherPoints) || resource !== this.gameProjectResource) return
      this.redrawPictures(resource)
    })
    return this.syncingSheets
  }

  /** Waits until the maps have every picture the host told of: before that, one that was just made cannot be laid. */
  async sheetsAreRead(): Promise<void> {
    await this.syncingSheets
  }

  /** Somebody drew on a picture of a sheet: read its file again and draw everything with it anew. `latest` as above. */
  pictureChanged(spriteSetId: string, latest: () => SpriteSetData | undefined = () => undefined): Promise<void> {
    // Steps drawn on a picture are data of the sheet, and no map may name the sheet of a figure.
    this.together.sheetChanged(spriteSetId, latest)
    this.syncingSheets = (this.syncingSheets ?? Promise.resolve()).then(async () => {
      const resource = this.gameProjectResource
      const sheet = resource?.spriteSets.get(spriteSetId)
      if (!resource || !sheet?.data || !(await sheet.takePictures(() => latest() ?? sheet.data))) return
      if (resource === this.gameProjectResource) this.redrawPictures(resource, spriteSetId)
    })
    return this.syncingSheets
  }

  /** `of`: only this sheet looks different, and maps without it stay as they are. */
  private redrawPictures(resource: GameProjectResource, of?: string): void {
    // Every map, not only the open one: a map builds its tiles once and keeps them.
    for (const map of resource.maps.values()) {
      const sheets = map.mapData?.spriteSets
      if (of !== undefined && sheets && !sheets.some(({ id }) => id === of)) continue
      for (const tileMap of map.tileMaps()) refreshAllTileGraphics(tileMap, map)
      // What a sheet says about its walls comes and goes with it.
      map.refreshAllTileSolids()
    }
    for (const scene of livingMaps(this.excalibur)) if (scene instanceof MapScene) scene.refreshPictures()
    const shown = this.activeMapScene()
    if (shown && this.areToolsHere()) applyEditorViewMode(shown)
  }

  private stopOptions: (() => void) | null = null

  /**
   * The options of the person at this device (`PlayerOptions`), from the
   * host's own store. The options page of the game writes them. A change
   * applies at once, whoever made it, and lasts over maps and runs. A host
   * that gives none has them in memory.
   */
  setPlayerOptions(options: PlayerOptions | undefined): void {
    this.stopOptions?.()
    const next = options ?? new StoragePlayerOptions()
    setPlayerOptions(this.excalibur, next)
    this.stopOptions = next.onChanged(() => this.applyPlayerOptions())
    this.applyPlayerOptions()
  }

  private applyPlayerOptions(): void {
    const { handed, largeLetters } = playerOptions(this.excalibur)
    setTouchHand(this.excalibur, handed)
    setLargeLetters(this.excalibur, largeLetters)
    this.activeMapScene()?.setLocale(this.playLocale)
    this.events.emit(EngineEvent.PLAYER_OPTIONS_CHANGED, {})
  }

  /** The language runs show text in; `undefined` = the project's default. */
  get playLocale(): string | undefined {
    return chosenLocale(playerOptions(this.excalibur), this.loader.languages)
  }

  /**
   * Choose the language of runs, as the options page of the game does: it is
   * one of the player's options. `undefined` = the default of each project.
   * One the project does not have is kept, and its default is shown.
   */
  setPlayLocale(locale: string | undefined): void {
    playerOptions(this.excalibur).set({ gameLanguage: locale ?? '' })
  }

  /**
   * Who the person at this keyboard is, in the save record. Session
   * state, defaulting to {@link LOCAL_PLAYER_ID}.
   */
  private _localPlayerId: string = LOCAL_PLAYER_ID
  private _soundAssetRoot: string | undefined

  /**
   * Name the local player — the key their half of the save record is
   * filed under (`players[id]`).
   *
   * Supplied by the host, because only the host knows who is sitting
   * there: the GJS maker reads a stable id out of GSettings, the
   * browser host has none and keeps the default. It must NOT be a peer
   * id — a peer id is new every session, and a position filed under it
   * would be lost on reconnect. See `docs/concepts/save-record.md`.
   *
   * Takes effect for maps entered afterwards; the record already
   * written under the old id is left alone rather than renamed, which
   * keeps the operation lossless.
   */
  setLocalPlayerId(playerId: string | undefined): void {
    const next = playerId && playerId.length > 0 ? playerId : LOCAL_PLAYER_ID
    // The first seat was somebody else's.
    if (next !== this._localPlayerId && this.seats.length > 0) this.setSeats([])
    this._localPlayerId = next
  }

  /** Who plays at this device, and with what, each gamepad where it is now; empty = one player with everything. */
  get seats(): readonly Seat[] {
    return seatsOf(this.excalibur)
  }

  /**
   * Seat the players at this device, the one it belongs to first. With two and
   * more each hero hears their own source alone; with one, or none, every device
   * plays the one hero. To let somebody join or leave, give {@link seats} with
   * one more or less, so that a gamepad which changed its place stays known.
   *
   * Whoever has a seat has a hero: they come onto the map with the next frame, and go
   * with the seat. What is theirs waits in the save record (`newPlayerId` gives them their id).
   *
   * @throws SeatError when two have the same source, and nobody is seated anew.
   */
  setSeats(seats: readonly Seat[]): void {
    seatPlayers(this.excalibur, seats, this._localPlayerId)
    noteSeats(this.excalibur)
  }

  /**
   * Where the engine package's `assets/` directory lives on this host, so
   * `builtin:<id>` sounds can be found. Set before a project loads; a host
   * that never sets it hears project sounds only.
   */
  setSoundAssetRoot(root: string | undefined): void {
    this._soundAssetRoot = root
  }

  private _soundShelf: SoundShelf = blobShelf()

  /** Where this host keeps the sounds that come from the device that leads a run. Absent = in memory, as a page can. Set before a project loads. */
  setSoundShelf(shelf: SoundShelf): void {
    this._soundShelf = shelf
  }

  private _openSaveStore: OpenSaveStore | null = null

  /** How this host keeps saves. A host that never says it cannot save. */
  setSaveStore(open: OpenSaveStore | null): void {
    this._openSaveStore = open
  }

  /** Whether a friend builds along: an undo then says what it saw, so that their work stays. */
  setWatched(isWatched: boolean): void {
    this.history.isWatched = isWatched
  }

  private _isGuest = false

  /** Whether this peer plays in somebody else's session. Only the host saves: the file holds the world. */
  setGuest(isGuest: boolean): void {
    this._isGuest = isGuest
  }

  /** The saves of the loaded project; `null` without one, or on a host that cannot save. */
  get saveStore(): SaveStore | null {
    const projectId = this.gameProjectResource?.data?.id
    return projectId ? (this._openSaveStore?.(projectId) ?? null) : null
  }

  private _reducedMotion = false

  /** The host's "no animation" wish, at any time; a music crossfade and a zoom become cuts, a camera move a jump. */
  setReducedMotion(reduced: boolean): void {
    this._reducedMotion = reduced
  }

  /** The key the local player's record is filed under. */
  get localPlayerId(): string {
    return this._localPlayerId
  }

  /**
   * The player's zoom in a run: one whole step in (`direction` above 0), out
   * (below 0) or back to where the run rests (0).
   *
   * @returns `false` outside a run, where the host sets the zoom itself. A
   * paused run keeps its zoom.
   */
  stepPlayZoom(direction: number): boolean {
    const scene = this.activeMapScene()
    return scene !== null && (areHandsTaken(scene) || stepPlayCamera(scene, direction))
  }

  /** What tells one zoom a run set by itself from the next (`PlayCameraComponent.cut`); `null` outside a run. */
  get playZoomCut(): object | null {
    const scene = this.activeMapScene()
    return (scene && SessionState.get(scene, PlayCameraComponent)?.cut) ?? null
  }

  /** Begin a new game, see {@link RunControl.newGame}. */
  newGame(mapId?: string): Promise<boolean> {
    return this.run.newGame(mapId)
  }

  /** Begin a new game where the run that is on began, see {@link RunControl.restart}. */
  restart(start?: RunStart): Promise<boolean> {
    return this.run.restart(start)
  }

  /** What somebody who plays this project sees first, see {@link RunControl.openGame}. */
  openGame(): Promise<boolean> {
    return this.run.openGame()
  }

  /** Have the run save itself in the next calm moment. */
  wishSave(): void {
    const scene = this.activeMapScene()
    if (scene) wishSave(scene)
  }

  /** Go on from what is in a slot, see {@link RunControl.loadSlot}. */
  loadSlot(slotId: SaveSlotId): Promise<SaveLoadFailure | null> {
    return this.run.loadSlot(slotId)
  }

  /** Go on from a save, see {@link RunControl.loadSave}. */
  loadSave(file: SaveFile, slotId?: SaveSlotId, start?: RunStart): Promise<SaveLoadFailure | null> {
    return this.run.loadSave(file, slotId, start)
  }

  /**
   * The host saw a finger outside the canvas (on its Play button, say), so
   * a run shows the on-screen controls from its first frame. A finger on the
   * canvas is noticed without this.
   */
  noteTouch(): void {
    noteFinger(this.excalibur)
  }

  /** The device has a touch screen: the same, until the first key or a mouse says that nobody uses it. */
  noteTouchscreen(): void {
    noteTouchscreen(this.excalibur)
  }

  /** The host saw a click outside the canvas: a run needs no on-screen controls until the next finger. */
  noteClick(): void {
    noteClick(this.excalibur)
  }

  /**
   * Whether one of these fingers, in CSS pixels of the canvas, is on an
   * on-screen control. For a host with gestures of its own: such a finger is
   * not one half of a pinch, wherever a held stick has taken it since. In a
   * paused run every finger is the pause window's.
   */
  ownsFingers(points: ReadonlyArray<{ x: number; y: number }>): boolean {
    const scene = this.activeMapScene()
    if (!scene) return false
    return areHandsTaken(scene) || holdsTouchControl(scene) || points.some(({ x, y }) => isOnTouchControl(scene, x, y))
  }

  /** What a playtest driver reads back from the running game, see {@link runtimeSnapshot}. `null` without an active map. */
  getRuntimeSnapshot(): RuntimeSnapshot | null {
    const scene = this.activeMapScene()
    return scene && runtimeSnapshot(scene, this._localPlayerId)
  }

  /** The stable placement id of a runtime entity, for events that carry `Entity.id`. */
  placementIdOf(entityId: number): string | null {
    const entity = this.activeMapScene()?.world.entityManager.getById(entityId)
    return entity?.get(PlacementIdComponent)?.id ?? null
  }

  /**
   * Set one flag of the running game — what the Game memory panel calls.
   * `thing` names the owning placement for a `scope: 'thing'` flag.
   *
   * It goes through `FLAG_SET`, so `FlagSystem` stays the record's only
   * writer and the states re-resolve on the next frame. Returns `false`
   * when nothing was written: no run, an undeclared flag, a value of the
   * wrong kind. See {@link writeFlag}.
   */
  setFlag(flag: string, value: FlagValue, thing?: string): boolean {
    const scene = this.activeMapScene()
    if (!scene) return false
    return writeFlag(scene.mapEvents, scene, scene.flags, flag, value, thing)
  }

  /** The local player has no record until something writes one; the panel's first edit is that write. */
  private seatLocalPlayer(scene: MapScene, playerId: string): void {
    if (playerId !== this._localPlayerId || !isWorldAlive(scene)) return
    SessionState.get(scene, GameSaveStateComponent)?.playerRecord(playerId)
  }

  /** Make a player hold exactly `qty` of an item — the Game memory panel's bag write. See {@link writeBagItem}. */
  setBagItem(playerId: string, itemId: string, qty: number): boolean {
    const scene = this.activeMapScene()
    if (scene) this.seatLocalPlayer(scene, playerId)
    return scene ? writeBagItem(scene.mapEvents, scene, scene.items, playerId, itemId, qty) : false
  }

  /** Make a player hold exactly `amount` gold. See {@link writeGold}. */
  setGold(playerId: string, amount: number): boolean {
    const scene = this.activeMapScene()
    if (scene) this.seatLocalPlayer(scene, playerId)
    return scene ? writeGold(scene.mapEvents, scene, playerId, amount) : false
  }

  /** Put an item into a slot, or empty the slot for `null`. See {@link writeEquipped}. */
  setEquipped(playerId: string, slot: SlotId, itemId: string | null): boolean {
    const scene = this.activeMapScene()
    if (scene) this.seatLocalPlayer(scene, playerId)
    return scene ? writeEquipped(scene.mapEvents, scene, scene.items, playerId, slot, itemId) : false
  }

  /** Milliseconds until the map in the editor looks different by itself, see {@link untilNextPicture}. */
  untilNextPicture(): number {
    const scene = this.activeMapScene()
    // While somebody holds the world no picture moves on.
    return scene && !isWorldHeld(scene) ? untilNextPicture(scene) : Number.POSITIVE_INFINITY
  }

  /** Whether the world of the map on the screen is alive, see {@link isWorldAlive} (`false` without a map). */
  isWorldAlive(): boolean {
    const scene = this.activeMapScene()
    return scene ? isWorldAlive(scene) : false
  }

  /** Whether somebody plays at this device, see {@link isPlayedHere} (`false` without a map). */
  isPlayedHere(): boolean {
    const scene = this.activeMapScene()
    return scene ? isPlayedHere(scene) : false
  }

  /** Whether the tools are on the map on the screen, see {@link areToolsHere} (`false` without a map). */
  areToolsHere(): boolean {
    const scene = this.activeMapScene()
    return scene ? areToolsHere(scene) : false
  }

  // ──────────────────────────────────────────────────────────────
  // Tile collision refresh
  // ──────────────────────────────────────────────────────────────

  /**
   * Re-apply `tile.solid` for every placement of a sprite definition, so
   * flipping its `solid` flag takes effect without a scene rebuild.
   */
  refreshTileSolidsForSprite(spriteSetId: string, spriteId: number): void {
    const scene = this.activeMapScene()
    if (!scene) return
    scene.mapResource.refreshTileSolidsForSprite(spriteSetId, spriteId)
    // The wall hatching draws what the colliders say, so it has to
    // follow the same edit — a tile marked "Wall" in the tileset
    // otherwise stays un-hatched on the open map until the next paint.
    refreshWallOverlayFor(scene)
  }

  /**
   * Whole-set variant of {@link refreshTileSolidsForSprite} — a peer's
   * descriptor update carries the whole set, not which sprite changed.
   * `sheet` is the set as the host has it now: the maps here were built from a
   * copy of their own, which would go on saying what was a wall before.
   */
  refreshTileSolidsForSpriteSet(spriteSetId: string, sheet?: SpriteSetData | null): void {
    if (sheet) this.together.sheetChanged(spriteSetId, () => sheet)
    const scene = this.activeMapScene()
    if (!scene) return
    const own = scene.mapResource.getSpriteSetResource(spriteSetId)
    if (own?.data && sheet) own.data = { ...own.data, sprites: sheet.sprites, pieces: sheet.pieces }
    scene.mapResource.refreshTileSolidsForSpriteSet(spriteSetId)
    refreshWallOverlayFor(scene)
  }

  // ──────────────────────────────────────────────────────────────
  // Observers — all rebind across map switches
  // ──────────────────────────────────────────────────────────────

  /**
   * Subscribe to view-flag changes. Fires once synchronously with the
   * current snapshot, then on every flag mutation.
   */
  onEditorViewModeChanged(cb: (flags: EditorViewFlags) => void): () => void {
    return this.viewMode.onChanged(cb)
  }

  /**
   * Subscribe to undo-stack changes — see {@link CommandHistory.onChanged}.
   * Keeps `win.undo` / `win.redo` `GAction.enabled` in sync.
   */
  onUndoStackChanged(cb: (state: { canUndo: boolean; canRedo: boolean }) => void): () => void {
    return this.history.onChanged(cb)
  }

  /** Subscribe to the pointer's world position — see {@link observePointerWorld}. */
  onPointerMoved(cb: (event: PointerWorldEvent) => void): () => void {
    return observePointerWorld(this.pointerHost(), cb)
  }

  /** Subscribe to the pointer's tile position, deduped per tile — see {@link observePointerTile}. */
  onPointerTileChanged(cb: (event: PointerTileEvent) => void): () => void {
    return observePointerTile(this.pointerHost(), cb)
  }

  /**
   * Move the pointer to tile `(tileX, tileY)` as if the mouse had — the
   * hover overlays then show what a click there would do. See
   * {@link synthesizePointerMoveAtTile}. Returns `false` without an
   * active map.
   */
  hoverTileAt(tileX: number, tileY: number): boolean {
    return synthesizePointerMoveAtTile(this.pointerHost(), tileX, tileY)
  }

  /**
   * Report a "press and hold" at canvas position `(screenX, screenY)` —
   * see {@link EngineEvent.POINTER_LONG_PRESS} for why the recogniser
   * lives in the host and not in `PointerGestureSystem`.
   */
  longPressAt(screenX: number, screenY: number): void {
    this.mapEvents?.emit(EngineEvent.POINTER_LONG_PRESS, { screenPos: { x: screenX, y: screenY } })
  }

  /** Whether a tile of the map lies at this point of the canvas: beside it the tools do nothing. */
  isOnMap(screenX: number, screenY: number): boolean {
    const scene = this.activeMapScene()
    return !!scene && tileUnder(scene, new Vector(screenX, screenY)) !== null
  }

  /**
   * Subscribe to the local placement-selection set. Used by
   * `CollabSession` to broadcast our selection over awareness.
   */
  onSelectionChanged(cb: (placementIds: string[]) => void): () => void {
    return this.session.onSelectionChanged(cb)
  }

  private pointerHost() {
    return {
      excalibur: this.excalibur,
      events: this.events,
      activeScene: () => this.activeMapScene(),
    }
  }

  /**
   * Active `MapScene` or `null` if Excalibur's current scene isn't a map
   * (boot screen, loader, etc.). Centralises the `instanceof` narrowing
   * so every collaborator agrees on what "the active map" means.
   */
  private activeMapScene(): MapScene | null {
    const scene = this.excalibur.currentScene
    return scene instanceof MapScene ? scene : null
  }

  /** Where to say something to the map on the screen; `null` while there is none. */
  get mapEvents(): EventEmitter<EngineEventMap> | null {
    return this.activeMapScene()?.mapEvents ?? null
  }

  private setStatus(status: EngineStatus): void {
    if (this.status === status) return
    this.logger.info(`Engine status changed from ${this.status} to ${status}`)
    this.status = status
    this.events.emit(EngineEvent.STATUS_CHANGED, { status })
  }
}
