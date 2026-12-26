import { type Actor, Color, DisplayMode, EventEmitter, Engine as ExcaliburEngine, Logger, Vector } from 'excalibur'
import type { Command } from './commands/index.ts'
import {
  type ActiveZone,
  DragIntentComponent,
  MapCursorComponent,
  type EditorTool,
  type EditorViewFlags,
  DialogueStateComponent,
  GameSaveStateComponent,
  LOCAL_PLAYER_ID,
  saveSnapshot,
  type SaveSnapshot,
  InputSourceComponent,
  AskStateComponent,
  PlayerActorComponent,
  PlayerComponent,
  EntityStatesComponent,
  PlacementIdComponent,
  SkipOfferComponent,
  PausedComponent,
  TitleStateComponent,
  SaveCardsComponent,
  MenuStateComponent,
} from './components/index.ts'
import { StatsComponent } from './components/stats.component.ts'
import { StatsRuntimeComponent } from './components/stats-runtime.component.ts'
import type { HistoryStep } from './commands/types.ts'
import { CommandHistory } from './engine/command-history.ts'
import { EditOperations } from './engine/edit-operations.ts'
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
import { type MapLoadOptions, ProjectLoader } from './engine/project-loader.ts'
import { synthesizePointerMoveAtTile } from './engine/pointer-synthesis.ts'
import { announceSkinChange, skinKey } from './engine/skin-change.ts'
import { GraphicsRecoveryPlugin } from './engine/graphics-recovery.plugin.ts'
import { RectangleUploadPlugin } from './engine/rectangle-upload.plugin.ts'
import { SpriteEdgePlugin } from './engine/sprite-edge.plugin.ts'
import { ViewModeController } from './engine/view-mode.controller.ts'
import type { GameProjectResource, MissingPicture } from './resource/GameProjectResource.ts'
import type { TerrainAddress } from './resource/terrain.ts'
import type { TileStamp } from './resource/tile-stamp.ts'
import { MapScene } from './scenes/map.scene.ts'
import { AssistantPresenceController } from './services/assistant-presence.ts'
import { ASSISTANT_PEER_ID } from './sync/awareness.ts'
import { applyEditorViewMode } from './services/editor-view.ts'
import { resolveTitle } from './services/title-config.ts'
import type { SaveFile } from './format/save-file.ts'
import { SaveLoadFailure } from './services/save-load.ts'
import type { SaveCardFailure } from './services/save-menu.ts'
import type { OpenSaveStore, SaveSlotId, SaveSlotInfo, SaveStore } from './services/save-store.ts'
import { flashTiles } from './services/edit-flash.ts'
import { tileToWorldCenter } from './services/tile-geometry.ts'
import { findTileMapForLayer } from './services/tile-paint.service.ts'
import { attachPeerEditFlash } from './services/peer-edit-flash.ts'
import { placementTileCentre } from './services/placement-geometry.ts'
import { missedStopsOf } from './services/route-overlay.ts'
import { findPlacementActor } from './services/selection-highlight.ts'
import { setPictureSize } from './services/game-picture.ts'
import {
  chosenLocale,
  type PlayerOptions,
  playerOptions,
  setPlayerOptions,
  StoragePlayerOptions,
} from './services/player-options.ts'
import { stepPlayCamera } from './services/play-camera.ts'
import { optionsOpen } from './services/ask-state.ts'
import { writeFlag } from './services/flag-write.ts'
import { captureSnapshot } from './services/save-snapshot.ts'
import { writeBagItem, writeEquipped, writeGold } from './services/inventory-write.ts'
import { clearColour } from './services/clear-colour.ts'
import { applyRuntimeMode, isRuntimeModeActive } from './services/runtime-mode.ts'
import { actorFootOffset, actorTile } from './services/actor-tile.ts'
import { refreshAllTileGraphics } from './services/tile-graphics.manager.ts'
import { refreshWallOverlayFor } from './services/wall-overlay.ts'
import {
  EMPTY_VIEWPORT_INSET,
  insetCameraTarget,
  normalizeViewportInset,
  openingTarget,
  type ViewportInset,
  scrollAlong,
  uncoveredView,
  uncoverTarget,
} from './services/viewport-inset.ts'
import { revealEdit } from './services/history-reveal.ts'
import { type TileContent, whatLiesAt } from './services/what-lies-there.ts'
import { followUiSkin } from './services/scene-skin.ts'
import {
  holdsTouchControl,
  isOnTouchControl,
  noteTouch,
  setTouchHand,
  wakePauseButton,
  watchTouch,
} from './services/scene-touch.ts'
import { steadyClock } from './services/frame-steps.ts'
import { watchKeyTimes } from './services/key-times.ts'
import { watchGamepads } from './services/gamepads.ts'
import { watchHands } from './services/keyboard-seen.ts'
import { RunHome, setRunHome } from './services/run-home.ts'
import { topMenuPage } from './services/menu-state.ts'
import { isRunPaused, pauseRun, resumeRun } from './services/run-pause.ts'
import { setCoveredAreas } from './services/covered-areas.ts'
import { setCanQuit } from './services/host-quit.ts'
import { tileHistoryOf } from './services/tile-history.ts'
import type { UiRect } from './services/ui-anchor.ts'
import { setUiInset, type UiInset } from './services/ui-inset.ts'
import { resolveUiScreen } from './services/ui-screen.ts'
import type { WalkPreview } from './components/walk-preview.component.ts'
import type { WayDraft } from './components/pending-way.component.ts'
import { tapWay, undoWay, type WayTap, wayStart } from './services/way-drawing.ts'
import { walkerIdOf } from './services/route-overlay.ts'
import { EDITOR_CONSTANTS } from './utils/constants.ts'
import { wholeMapZoom } from './utils/play-camera.ts'
import { PlayCameraComponent } from './components/play-camera.component.ts'
import type { EditHistories } from './utils/edit-histories.ts'
import { SessionState } from './utils/session-state.ts'
import { clampZoom } from './utils/zoom.ts'
import { type AwarenessMessage, type DecodedOperation, type OwnEdit, RemoteCursorRenderer } from './sync/index.ts'
import type { FlagValue } from './types/data/EntityDefinition.ts'
import type { SlotId } from './types/data/slots.ts'
import type { EntityDefinition, LayerData, LayerPlane, ObjectPlacement, SpriteSetData } from './types/data/index.ts'
import {
  type ArrivalPickRequest,
  EngineEvent,
  type EngineEventMap,
  type MapCursorAsk,
  EngineStatus,
  type ProjectLoadOptions,
} from './types/index.ts'
import { boundsOf, mapPixelRect, nearestInBounds } from './services/map-bounds.ts'
import { keepMapInReach } from './services/map-in-reach.ts'

// The AI-assistant presence subsystem (cursor/awareness/follow/flash) lives
// in AssistantPresenceController; these constants are defined there and
// re-exported so existing `@pixelrpg/engine` import sites keep working.
export { DEFAULT_ASSISTANT_INFO } from './services/assistant-presence.ts'
export type { MapLoadOptions } from './engine/project-loader.ts'
export type { PointerTileEvent, PointerWorldEvent } from './engine/pointer-observers.ts'

/** Empty border per side, as a fraction of the view, that {@link Engine.frameMap} leaves around the map. */
const FRAME_MARGIN = 0.1

/**
 * What a playtest driver can read back from the running game.
 *
 * The save record's half of it is {@link SaveSnapshot} — `flags` (flat
 * and game-scoped, the shape every existing driver reads), the
 * thing-scoped values beside it, the removed things, and each player's
 * record. The rest is live frame state: where the hero stands right now,
 * what the text box says, what the input source publishes.
 */
export interface RuntimeSnapshot extends SaveSnapshot {
  /** Each player's bag (item id → quantity), copied out of `players` for the panel. */
  bags: Record<string, Record<string, number>>
  /** Each player's purse. */
  gold: Record<string, number>
  /** What each player holds, wears or carries, by slot. */
  equipped: Record<string, Partial<Record<SlotId, string>>>
  /** The LOCAL player's tile, read off the live actor. */
  playerTile: { x: number; y: number } | null
  /** The state `StateSystem` resolved per placement id that declares states; `null` = base composition. */
  placementStates: Record<string, string | null>
  /** The hero's facing direction. */
  facing: string | null
  /** The hero's live hit points, `null` without a `stats` component. */
  hp: { hp: number; maxHp: number; attack: number; defense: number } | null
  /** Whether the text box is open. */
  dialogueOpen: boolean
  /** The Skip control is on screen: a host's back gesture belongs to the scene then. */
  skipOffered: boolean
  /** The run stands still; a host's back gesture lets it go on. */
  paused: boolean
  /** The menu page on screen, the title page included: its rows and which one a confirm picks. */
  menu: { page: string; rows: string[]; cursor: number } | null
  /** What the open box says: its speaker and the text of the page on screen (null when closed). */
  dialogue: { speaker: string | null; text: string; page: number; pageCount: number } | null
  /** The open question: option count, highlighted row, rows visible and live, whether the player may back out. */
  ask: { count: number; highlight: number; rowsOpen: boolean; leavable: boolean } | null
  /** What the input source publishes this frame. */
  input: { actionHeld: boolean; confirmHeld: boolean; cancelHeld: boolean; menuY: number } | null
  /**
   * The slots as they were last read (`SAVE_SLOTS_READ`), and what went wrong
   * last with one. `null` outside a run, and where this player cannot save.
   */
  saves: { slots: readonly SaveSlotInfo[]; failed: Partial<Record<SaveSlotId, SaveCardFailure>> } | null
}

/**
 * The editor's façade over Excalibur.
 *
 * Every public method here delegates to one collaborator, each of which
 * owns a single slice of engine behaviour:
 *
 * - {@link ProjectLoader} — project + map loading and scene switching
 * - {@link EditorSession} — the per-scene tool / tile / brush / layer /
 *   selection state on the session-singleton
 * - {@link ViewModeController} — render-only editor view flags
 * - {@link CommandHistory} — the op-log: execute, undo, redo, remote apply
 * - {@link LayerOperations} — layer list + its persisted flags
 * - {@link EditOperations} — programmatic (D-Bus/MCP) map edits
 * - {@link AssistantPresenceController} — the in-process AI collaborator's
 *   cursor, presence and camera follow
 *
 * The façade itself owns only what is genuinely engine-wide: the
 * Excalibur instance, the status field, and the narrowing of Excalibur's
 * current scene to a `MapScene`.
 */
export class Engine {
  public status: EngineStatus = EngineStatus.INITIALIZING
  public readonly events = new EventEmitter<EngineEventMap>()

  public readonly excalibur: ExcaliburEngine
  private _backdropColor: Color = Color.Transparent
  private readonly logger = Logger.getInstance()

  private readonly assistant: AssistantPresenceController
  private readonly loader: ProjectLoader
  private readonly session: EditorSession
  private readonly viewMode: ViewModeController
  private readonly history: CommandHistory
  private readonly layers: LayerOperations
  private readonly zones: ZoneOperations
  private readonly edits: EditOperations
  /** Unsubscribe for the receive-side edit flash; `null` once stopped. */
  private detachPeerEditFlash: (() => void) | null = null

  /** Canvas edges the host's chrome covers — see {@link setViewportInset}. */
  private _viewportInset: ViewportInset = EMPTY_VIEWPORT_INSET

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
      this.isRuntimeMode(),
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

    // The assistant-presence subsystem reads the active scene + camera from
    // the engine and builds its cursor renderer bound to this engine.
    this.assistant = new AssistantPresenceController({
      host: {
        getActiveScene: activeScene,
        getCamera: () => this.excalibur.currentScene?.camera ?? null,
        aimAt: (point) => this._aimAt(point),
      },
      createRenderer: (awareness) => new RemoteCursorRenderer(this, awareness),
    })

    this.loader = new ProjectLoader({
      excalibur: this.excalibur,
      events: this.events,
      get backdropColor(): Color {
        return self._backdropColor
      },
      setStatus: (status) => this.setStatus(status),
      isRuntimeMode: () => this.isRuntimeMode(),
      playLocale: () => this.playLocale,
      localPlayerId: () => this._localPlayerId,
      soundAssetRoot: () => this._soundAssetRoot,
      reducedMotion: () => this._reducedMotion,
      audioSettings: () => playerOptions(this.excalibur),
      saveStore: () => this.saveStore,
      isGuest: () => this._isGuest,
    })
    this.session = new EditorSession(activeScene, this.events)
    this.viewMode = new ViewModeController(this.excalibur, activeScene, this.events)
    this.history = new CommandHistory(activeScene, this.events, {
      currentMapId: () => this.currentMapId,
      closedMap: (mapId) => {
        this.releaseMap(mapId)
        return this.gameProjectResource?.getMapForData(mapId) ?? null
      },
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
    this.excalibur.on('postupdate', (evt: { elapsed?: number; delta?: number }) =>
      this.assistant.tickCameraFollow(evt.elapsed ?? evt.delta ?? 16),
    )

    this.excalibur.on('preupdate', () => {
      const scene = this.activeMapScene()
      const map = scene?.mapResource?.mapData
      if (scene && map) keepMapInReach(scene, map, this._viewportInset)
    })

    // Receive-side edit attribution: a remote op that carries an
    // `origin` flashes in that actor's colour. Today only the AI sets
    // one, and only the engine knows its colour.
    this.detachPeerEditFlash = attachPeerEditFlash({
      events: this.events,
      host: { getActiveScene: activeScene },
      colourFor: (origin) => (origin === ASSISTANT_PEER_ID ? this.assistant.colour : null),
    })

    // Teleport host wiring: `TeleportSystem` emits the intent (it has no
    // engine reference); the engine — the only owner of scene switching —
    // performs it.
    this.events.on(EngineEvent.TELEPORT_REQUESTED, ({ targetMapId, targetTileX, targetTileY, facing }) =>
      this.loader.teleport(targetMapId, targetTileX, targetTileY, facing),
    )
    this.hearBeginRequests()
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
   * screen, forget the engine's own record of them: somebody else is about to
   * change that data.
   */
  releaseMap(mapId: string): void {
    const map = this.gameProjectResource?.getMapResource(mapId)
    if (mapId === this.currentMapId) map?.syncShadowToMapData()
    else map?.releaseTileMaps()
  }

  async start(): Promise<void> {
    this.excalibur.start()
    this.setStatus(EngineStatus.RUNNING)
  }

  async stop(): Promise<void> {
    this.assistant.dispose()
    this.detachPeerEditFlash?.()
    this.detachPeerEditFlash = null
    this.stopOptions?.()
    this.stopOptions = null
    this.loader.disposeAudio()
    this.excalibur.stop()
    this.setStatus(EngineStatus.READY)
  }

  /**
   * The end of this engine: a stopped one still listens on the canvas and keeps
   * its scenes and textures. The host's graphics context has to be current.
   */
  dispose(): void {
    void this.stop()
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

  getObjectBrush(): string | null {
    return this.session.objectBrush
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

  /** The live placement `placementId` names on the active map, or `null`. */
  getPlacement(placementId: string): ObjectPlacement | null {
    return this.activeMapScene()?.mapResource?.mapData?.objectPlacements?.find((p) => p.id === placementId) ?? null
  }

  /** Every thing on the active map as it is now; empty without a map. */
  getPlacements(): readonly ObjectPlacement[] {
    return this.activeMapScene()?.mapResource?.mapData?.objectPlacements ?? []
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

  /**
   * Draw the round of `placementId`: until `null` ends it, every tap on the
   * canvas is a stop and reaches no tool. The system emits
   * `ROUND_STOP_REQUESTED` and the host answers with {@link tapRoundStop}.
   */
  armRoundStops(placementId: string | null): void {
    this.session.pendingStops = placementId
  }

  /** Whose round is being drawn, or `null`. */
  getPendingStops(): string | null {
    return this.session.pendingStops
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

  /** Whether the mouse is moving a thing right now. */
  isDraggingThing(): boolean {
    const scene = this.activeMapScene()
    return !!scene && SessionState.get(scene, DragIntentComponent)?.intent === 'move'
  }

  /** Put a thing the mouse is moving back where it was; `false` when there is none. */
  putThingBack(): boolean {
    if (!this.isDraggingThing()) return false
    this.events.emit(EngineEvent.PLACEMENT_PUT_BACK_REQUESTED, {})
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

  /** The question this map is collecting an arrival tile for, or `null`. */
  getPendingArrivalPick(): ArrivalPickRequest | null {
    return this.session.pendingArrivalPick
  }

  /**
   * Draw the way of the walk whose card is open, from where its walker is
   * placed; `null` draws none. Only while `preview.ownerId` is the selection.
   */
  previewWalk(preview: WalkPreview | null): void {
    this.session.walkPreview = preview
  }

  /**
   * Smoothly pan the camera so a placement becomes the viewport centre.
   * The 400ms default reads as a clear "the editor moved me" cue without
   * dragging when stepping through a list of objects.
   *
   * `false` when there is no active map, the id matches nothing, or
   * Excalibur's `move()` rejects (e.g. the camera is following an actor).
   */
  async focusOnPlacement(placementId: string, durationMs = 400): Promise<boolean> {
    const scene = this.activeMapScene()
    if (!scene) return false
    const centre = placementTileCentre(scene.mapResource?.mapData, placementId)
    if (!centre) return false
    const target = insetCameraTarget(centre, this._viewportInset, scene.camera.zoom)
    if (durationMs <= 0) {
      scene.camera.pos = new Vector(target.x, target.y)
      return true
    }
    try {
      await scene.camera.move(new Vector(target.x, target.y), durationMs)
      return true
    } catch {
      return false
    }
  }

  /**
   * Point at the tiles of a sheet: the camera goes to the first if it is out of
   * sight, and all of them are outlined for a moment. Returns the layer of the first, `null` when
   * none lies on the open map.
   */
  showTilesOf(spriteSetId: string): string | null {
    const scene = this.activeMapScene()
    const tiles = scene?.mapResource.tilesOf(spriteSetId) ?? []
    const [first] = tiles
    const target = scene && first && findTileMapForLayer(scene, first.layerId)
    if (!target) return null
    const { tileMap } = target
    const { x, y } = tileToWorldCenter(tileMap.pos, tileMap.tileWidth, tileMap.tileHeight, first.tileX, first.tileY)
    const { camera } = scene
    const aim = uncoverTarget(
      { x, y },
      { width: tileMap.tileWidth, height: tileMap.tileHeight },
      { pos: camera.pos, zoom: camera.zoom, resolution: this.excalibur.screen.resolution, inset: this._viewportInset },
    )
    if (aim) camera.pos = new Vector(aim.x, aim.y)
    flashTiles(scene, tileMap, tiles, Color.fromHex(EDITOR_CONSTANTS.HOVER_OBJECT_BORDER_COLOR), 5000)
    return first.layerId
  }

  /**
   * Look at a placement of the map that just opened, at once: with a map that
   * fits whole, and no row of it behind the chrome. `false` when there is no
   * such thing.
   */
  openAtPlacement(placementId: string): boolean {
    const scene = this.activeMapScene()
    const mapData = scene?.mapResource.mapData
    const centre = scene && placementTileCentre(mapData, placementId)
    if (!scene || !mapData || !centre) return false
    const { x, y } = this._aimAt(centre)
    scene.camera.pos = new Vector(x, y)
    return true
  }

  /** Where the camera looks at a point of the map from, with as little beside the map or behind the chrome as can be. */
  private _aimAt(point: { x: number; y: number }): { x: number; y: number } {
    const scene = this.activeMapScene()
    const mapData = scene?.mapResource.mapData
    if (!scene || !mapData) return point
    return openingTarget(point, mapPixelRect(mapData), {
      zoom: scene.camera.zoom,
      resolution: this.excalibur.screen.resolution,
      inset: this._viewportInset,
    })
  }

  /**
   * Move the camera so a placement is not behind the chrome {@link setViewportInset}
   * declared; at once, and only if it is. Returns what puts the camera back, which
   * it does unless the person has moved or zoomed the map since. `null` when
   * nothing moved.
   */
  uncoverPlacement(placementId: string): (() => void) | null {
    const scene = this.activeMapScene()
    const mapData = scene?.mapResource.mapData
    const centre = scene && placementTileCentre(mapData, placementId)
    if (!scene || !mapData || !centre) return null
    const { camera } = scene
    const target = uncoverTarget(
      centre,
      { width: mapData.tileWidth, height: mapData.tileHeight },
      { pos: camera.pos, zoom: camera.zoom, resolution: this.excalibur.screen.resolution, inset: this._viewportInset },
    )
    if (!target) return null
    const { x, y } = camera.pos
    const { zoom } = camera
    camera.pos = new Vector(target.x, target.y)
    return () => {
      const untouched = camera.zoom === zoom && camera.pos.x === target.x && camera.pos.y === target.y
      if (untouched) camera.pos = new Vector(x, y)
    }
  }

  /**
   * A key for the tile cursor of the open map: `step` moves it, `press` is a tap
   * with the tool in the hand, a `held` step is a drag of the mouse until
   * `let-go`. The view goes along. The answer is the tile it is on, `null` while
   * it is hidden or nothing is edited.
   */
  mapCursor(key: MapCursorAsk): { x: number; y: number } | null {
    const scene = this.activeMapScene()
    const mapData = scene?.mapResource.mapData
    if (!scene || !mapData) return null
    const { camera } = scene
    const view = uncoveredView({
      pos: camera.pos,
      zoom: camera.zoom,
      resolution: this.excalibur.screen.resolution,
      inset: this._viewportInset,
    })
    const isPlain = key.kind === 'let-go' || key.kind === 'hide'
    this.events.emit(EngineEvent.MAP_CURSOR_KEY, isPlain ? key : { ...key, view })
    const cursor = SessionState.get(scene, MapCursorComponent)
    if (!cursor?.shown) return null
    const { x, y } = cursor
    if (!isPlain) {
      // One sees the tiles beside it as well, but nothing beside the map for them.
      const from = nearestInBounds(mapData, x - 1, y - 1)
      const to = nearestInBounds(mapData, x + 1, y + 1)
      const around = { columns: to.x - from.x + 1, rows: to.y - from.y + 1, origin: from }
      const { tileWidth, tileHeight } = mapData
      const by = scrollAlong(mapPixelRect({ ...around, tileWidth, tileHeight }), view)
      if (by.x || by.y) camera.pos = new Vector(camera.pos.x + by.x, camera.pos.y + by.y)
    }
    return { x, y }
  }

  /** The topmost picture and thing on a tile of the open map, `null` without a map. */
  whatLiesAt(x: number, y: number): TileContent | null {
    const scene = this.activeMapScene()
    return scene ? whatLiesAt(scene, { x, y }) : null
  }

  /**
   * Frame the active map: centre the camera on it and zoom so the whole
   * map fits with a margin. A map opened for the first time (a new game)
   * would otherwise sit at 1x in a corner. Honours the viewport inset.
   *
   * @returns `false` when no map is active.
   */
  frameMap(): boolean {
    const scene = this.activeMapScene()
    const mapData = scene?.mapResource.mapData
    if (!scene || !mapData) return false
    const tw = mapData.tileWidth ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
    const th = mapData.tileHeight ?? EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
    const map = mapPixelRect({ ...boundsOf(mapData), tileWidth: tw, tileHeight: th })
    const res = this.excalibur.screen.resolution
    const availH = Math.max(1, res.height - this._viewportInset.bottom - this._viewportInset.top)
    const fit = wholeMapZoom({ width: res.width, height: availH }, map, FRAME_MARGIN)
    const zoom = clampZoom(fit, { min: EDITOR_CONSTANTS.MIN_ZOOM, max: EDITOR_CONSTANTS.MAX_ZOOM })
    scene.camera.zoom = zoom
    const target = insetCameraTarget(
      { x: map.left + map.width / 2, y: map.top + map.height / 2 },
      this._viewportInset,
      zoom,
    )
    scene.camera.pos = new Vector(target.x, target.y)
    return true
  }

  /** Look at the open map in its own size, from about here, with no more beside it than there has to be. */
  resetZoom(): void {
    const camera = this.activeMapScene()?.camera
    if (!camera) return
    camera.zoom = 1
    const { x, y } = this._aimAt(camera.pos)
    camera.pos = new Vector(x, y)
  }

  /**
   * Declare which canvas edges host chrome currently covers, so the
   * camera aims at the centre of what is still visible — the phone
   * sheet at its Half detent sits over the lower third of the map.
   *
   * Host state, not map state: it is per-participant and must never
   * ride the op-log.
   */
  setViewportInset(inset: Partial<ViewportInset> | null | undefined): void {
    this._viewportInset = normalizeViewportInset(inset)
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

  getViewportInset(): ViewportInset {
    return this._viewportInset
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
   * boundaries.
   */
  executeCommand(command: Command, origin?: string): void {
    this.history.execute(command, origin)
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
    const scene = this.activeMapScene()
    if (!step?.changed || !scene) return step
    const { resolution } = this.excalibur.screen
    revealEdit(scene, step.command, { resolution, inset: this._viewportInset, reducedMotion: this._reducedMotion })
    return step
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
  setPlacementOverrides(placementId: string, overrides: PlacementOverrides | undefined, origin?: string): boolean {
    return this.edits.setPlacementOverrides(placementId, overrides, origin)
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

  /** Read the view flags from the active scene (defaults without one). */
  getEditorViewFlags(): EditorViewFlags {
    return this.viewMode.getFlags()
  }

  /**
   * Toggle between editor and runtime mode on the active `MapScene`.
   * Ending a run shows the map as it was made; the next one goes on from
   * what the last remembers, see {@link newGame}. No-op without an active scene.
   */
  setRuntimeMode(active: boolean): void {
    if (!active) this.loader.stopped()
    else if (!this.isRuntimeMode()) this.loader.started()
    this.switchRuntimeMode(active)
    if (!active) for (const tell of this.atRunEnd?.splice(0) ?? []) tell()
  }

  private atRunEnd?: Array<() => void>

  /** Resolves when the run that is on ends; `null` when none is. */
  whenRunEnds(): Promise<void> | null {
    if (!this.isRuntimeMode()) return null
    this.atRunEnd ??= []
    const waiting = this.atRunEnd
    return new Promise((resolve) => waiting.push(resolve))
  }

  /** `isBetweenRuns`: the next run begins at once, so nobody sees the map as the editor shows it. */
  private switchRuntimeMode(active: boolean, withSound = true, isBetweenRuns = false): void {
    const scene = this.activeMapScene()
    if (!scene) return
    const isTurning = active !== this.isRuntimeMode()
    if (active && isTurning) {
      this.loader.updateScene(scene)
      scene.renewGameSystems()
    }
    // Sound lives only as long as a run: a run builds it, ending the run closes it.
    if (!active) this.loader.disposeAudio()
    else if (withSound) void this.loader.loadAudio()
    applyRuntimeMode(scene, active)
    refreshWallOverlayFor(scene)
    if (active) wakePauseButton(this.excalibur)
    // What was edited while the run was on waited until here.
    if (!active) this.loader.updateScene(scene)
    this.paintClearColour()
    // With them goes or comes the placement chrome (cell frames + logic
    // markers), so a playtest shows only the real sprites.
    if (isTurning && isBetweenRuns) scene.removeThings()
    else if (isTurning) scene.rebuildThings()
  }

  /**
   * Let the run stand still, with its pause window. A host calls it when the
   * player is no longer there. `false` where there is no run, or it does already.
   */
  pauseRun(): boolean {
    const scene = this.activeMapScene()
    return scene !== null && pauseRun(scene)
  }

  /** Let a paused run go on where it stood; `false` when none is paused. */
  resumeRun(): boolean {
    const scene = this.activeMapScene()
    return scene !== null && resumeRun(scene)
  }

  /** One step back in the open menu, as its cancel key does: to the page below, or on with the run. */
  leaveMenu(): void {
    this.events.emit(EngineEvent.MENU_LEAVE_REQUESTED, {})
  }

  private isPaused(): boolean {
    const scene = this.activeMapScene()
    return scene !== null && isRunPaused(scene)
  }

  /** Ask to skip the running scene, as a tap on the Skip control does. Nothing in a pause. */
  skipScene(): void {
    if (this.isPaused()) return
    this.events.emit(EngineEvent.SKIP_REQUESTED, {})
  }

  /** Back out of the open question, when it has a way out; nothing otherwise, and nothing in a pause. */
  leaveQuestion(): void {
    if (this.isPaused()) return
    this.events.emit(EngineEvent.ASK_LEAVE_REQUESTED, {})
  }

  /** The skin last announced — see {@link announceSkinChange}. */
  private announcedSkin = ''

  /**
   * The host changed the project it handed over (`ProjectLoadOptions.projectData`),
   * here or for a peer. The map being edited follows at once. A run in
   * progress takes the look and the picture size, and keeps the rest as it
   * started.
   */
  projectChanged(): void {
    const data = this.gameProjectResource?.data
    if (!data) return
    const scene = this.activeMapScene()
    if (scene && !this.isRuntimeMode()) this.loader.updateScene(scene)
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

  private syncingSheets?: Promise<void>

  /**
   * The host added a sprite set to the project it handed over, or took one
   * out: load it and draw what was waiting for it. One call after the other,
   * so a set is never loaded twice. `changed` is what the host knows about one
   * sheet now: how large its pictures stand is followed at once, by a hero who
   * is already walking only in the next run.
   */
  spriteSetsChanged(changed?: SpriteSetData): Promise<void> {
    this.syncingSheets = (this.syncingSheets ?? Promise.resolve()).then(async () => {
      const resource = this.gameProjectResource
      if (!resource) return
      const synced = await resource.syncSpriteSets()
      const sheet = changed && resource.spriteSets.get(changed.id)
      const isGrown = sheet && sheet.data.sprites.length !== changed.sprites.length
      const resized = isGrown ? await sheet.takePictures(changed) : sheet?.takeSize(changed?.worldHeight)
      if ((!synced && !resized) || resource !== this.gameProjectResource) return
      this.redrawPictures(resource)
    })
    return this.syncingSheets
  }

  private redrawPictures(resource: GameProjectResource): void {
    // Every map, not only the open one: a map builds its tiles once and keeps them.
    for (const map of resource.maps.values()) {
      for (const tileMap of map.tileMaps()) refreshAllTileGraphics(tileMap, map)
      // What a sheet says about its walls comes and goes with it.
      map.refreshAllTileSolids()
    }
    const scene = this.activeMapScene()
    scene?.refreshPlacementGraphicsForMode(this.isRuntimeMode())
    if (scene && !this.isRuntimeMode()) applyEditorViewMode(scene)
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
    setTouchHand(this.excalibur, playerOptions(this.excalibur).handed)
    this.activeMapScene()?.setLocale(this.playLocale)
    this.events.emit(EngineEvent.PLAYER_OPTIONS_CHANGED, {})
  }

  /** The language runs show text in; `undefined` = the project's default. */
  get playLocale(): string | undefined {
    return chosenLocale(playerOptions(this.excalibur), this.gameProjectResource?.data?.languages)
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
    this._localPlayerId = playerId && playerId.length > 0 ? playerId : LOCAL_PLAYER_ID
  }

  /**
   * Where the engine package's `assets/` directory lives on this host, so
   * `builtin:<id>` sounds can be found. Set before a project loads; a host
   * that never sets it hears project sounds only.
   */
  setSoundAssetRoot(root: string | undefined): void {
    this._soundAssetRoot = root
  }

  private _openSaveStore: OpenSaveStore | null = null

  /** How this host keeps saves. A host that never says it cannot save. */
  setSaveStore(open: OpenSaveStore | null): void {
    this._openSaveStore = open
  }

  /** Whether a friend is here whose app keeps our work when they undo; ours does the same for them then. */
  setFriendKeepsWork(keeps: boolean): void {
    this.history.isWatched = keeps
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
    return scene !== null && (isRunPaused(scene) || stepPlayCamera(scene, direction))
  }

  /** What tells one zoom a run set by itself from the next (`PlayCameraComponent.cut`); `null` outside a run. */
  get playZoomCut(): object | null {
    const scene = this.activeMapScene()
    return (scene && SessionState.get(scene, PlayCameraComponent)?.cut) ?? null
  }

  /**
   * Begin a new game: nothing of the last run is left, neither what it
   * remembers nor what it did to the map, and the hero stands on the spawn
   * point of `mapId` (default: the map the game begins with). The open map
   * keeps its undo stack, selection and zoom.
   *
   * @returns `false` when there was nothing to begin or {@link setRuntimeMode}
   * stopped it before it did. Rejects when the map cannot be loaded.
   */
  newGame(mapId?: string): Promise<boolean> {
    return this.loader.newGame(mapId, () => this.beginAnew())
  }

  /**
   * Begin a new game where the run that is on began: on that map, whatever
   * door or save it went through since. Without a run it begins on the open map.
   * Answers like {@link newGame}.
   */
  restart(): Promise<boolean> {
    return this.loader.restart(() => this.beginAnew())
  }

  private beginAnew(withSound = true): void {
    if (this.isRuntimeMode()) this.switchRuntimeMode(false, false, true)
    this.activeMapScene()?.forgetRun()
    this.switchRuntimeMode(true, withSound)
  }

  /**
   * What somebody who plays this project sees first: its title page, or the
   * game itself where `startup.title.skip` says so. For a host that runs a
   * finished game; an editor begins its test runs with {@link setRuntimeMode}.
   * Answers like {@link newGame}.
   */
  openGame(): Promise<boolean> {
    const resource = this.gameProjectResource
    const { skip, image } = resolveTitle(resource?.data.startup.title)
    setRunHome(this.excalibur, skip ? RunHome.Game : RunHome.Title)
    if (!resource || skip) return this.newGame()
    return this.loader.newGame(undefined, () => {
      this.beginAnew(false)
      const scene = this.activeMapScene()
      if (!scene) return
      SessionState.set(scene, new TitleStateComponent(image && resource.resolvePath(image.path)))
      // From here to the first page too.
      if (!isRunPaused(scene)) SessionState.set(scene, new PausedComponent(false))
    })
  }

  /** Go on from what is in a slot: {@link loadSave} with the reading before it. Never rejects. */
  async loadSlot(slotId: SaveSlotId): Promise<SaveLoadFailure | null> {
    const content = await this.saveStore?.read(slotId).catch(() => null)
    if (content && 'file' in content) return this.loadSave(content.file, slotId)
    this.events.emit(EngineEvent.SAVE_LOAD_FAILED, { reason: SaveLoadFailure.NoSave, slotId })
    return SaveLoadFailure.NoSave
  }

  /** Begin a run the way the player asked for in a menu; the systems have no engine to ask. */
  private hearBeginRequests(): void {
    const begin = (beginning: Promise<boolean>) =>
      beginning.catch((error: unknown) => {
        const cause = error instanceof Error ? error : new Error(String(error))
        this.events.emit(EngineEvent.ERROR, { message: 'The game could not begin', cause })
      })
    this.events.on(EngineEvent.NEW_GAME_REQUESTED, ({ here }) => {
      void begin(here ? this.restart() : this.newGame())
    })
    this.events.on(EngineEvent.TITLE_REQUESTED, () => void begin(this.openGame()))
    this.events.on(EngineEvent.LOAD_REQUESTED, ({ slotId }) => void this.loadSlot(slotId))
  }

  /**
   * Go on from a save, in the place of a run that is on or from the editor.
   * Never rejects. The answer is `null` or why not, and then nothing has
   * changed; it is also announced, as `SAVE_LOADED` or `SAVE_LOAD_FAILED`.
   *
   * @param slotId where `file` was read. A save by itself may then write over
   * a newer build's save there: it is the one the player went on with.
   */
  loadSave(file: SaveFile, slotId?: SaveSlotId): Promise<SaveLoadFailure | null> {
    wakePauseButton(this.excalibur)
    return this.loader.loadSave(file, slotId)
  }

  /**
   * The host saw a finger outside the canvas (on its Play button, say), so
   * a run shows the on-screen controls from its first frame. A finger on the
   * canvas is noticed without this.
   */
  noteTouch(): void {
    noteTouch(this.excalibur)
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
    return isRunPaused(scene) || holdsTouchControl(scene) || points.some(({ x, y }) => isOnTouchControl(scene, x, y))
  }

  /**
   * Read-back of the running game for a playtest driver: the save
   * record and the player's tile. `null` without an active map scene.
   *
   * `flags` stays the flat game-scoped bag every existing driver reads;
   * the rest of the record — thing-scoped values, removed things, each
   * player's position — sits beside it. See
   * `docs/concepts/save-record.md`.
   */
  getRuntimeSnapshot(): RuntimeSnapshot | null {
    const scene = this.activeMapScene()
    if (!scene) return null
    const record = captureSnapshot(scene, scene.componentRegistry, this._localPlayerId)
    const snap = saveSnapshot(record, this._localPlayerId)
    const player = scene.world.entities.find((e): e is Actor => e.has(PlayerComponent))
    const map = scene.mapResource?.mapData
    const tw = map?.tileWidth ?? 16
    const th = map?.tileHeight ?? 16
    const ask = SessionState.get(scene, AskStateComponent)
    const box = SessionState.get(scene, DialogueStateComponent)
    const src = SessionState.get(scene, InputSourceComponent)
    const saves = SessionState.get(scene, SaveCardsComponent)
    const openMenu = SessionState.get(scene, MenuStateComponent)
    const menu = openMenu && topMenuPage(openMenu)
    const placementStates: Record<string, string | null> = {}
    for (const e of scene.world.entities) {
      const states = e.get(EntityStatesComponent)
      const id = e.get(PlacementIdComponent)?.id
      if (states && id) placementStates[id] = states.activeStateId
    }
    return {
      ...snap,
      bags: Object.fromEntries(Object.entries(snap.players).map(([id, p]) => [id, { ...p.bag }])),
      gold: Object.fromEntries(Object.entries(snap.players).map(([id, p]) => [id, p.gold])),
      equipped: Object.fromEntries(Object.entries(snap.players).map(([id, p]) => [id, { ...p.equipped }])),
      placementStates,
      playerTile: player ? footTile(player, tw, th) : null,
      facing: player?.get(PlayerActorComponent)?.facing ?? null,
      hp: (() => {
        const live = player?.get(StatsRuntimeComponent)
        const authored = player?.get(StatsComponent)
        return live
          ? { hp: live.hp, maxHp: live.maxHp, attack: authored?.attack ?? 0, defense: authored?.defense ?? 0 }
          : null
      })(),
      dialogueOpen: box != null,
      skipOffered: SessionState.get(scene, SkipOfferComponent) != null,
      paused: isRunPaused(scene),
      menu: menu ? { page: menu.id, rows: menu.rows.map(({ id }) => id), cursor: menu.cursor } : null,
      saves: saves?.slots ? { slots: saves.slots, failed: Object.fromEntries(saves.failures) } : null,
      dialogue: box
        ? {
            speaker: box.speaker,
            text: (box.pages[box.page] ?? []).join(' '),
            page: box.page,
            pageCount: box.pages.length,
          }
        : null,
      ask: ask
        ? {
            count: ask.count,
            highlight: ask.highlight,
            rowsOpen: box ? optionsOpen(box) : false,
            leavable: ask.cancelIndex !== null,
          }
        : null,
      input: src
        ? { actionHeld: src.actionHeld, confirmHeld: src.confirmHeld, cancelHeld: src.cancelHeld, menuY: src.menuY }
        : null,
    }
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
    return writeFlag(this.events, scene, scene.flags, flag, value, thing)
  }

  /** The local player has no record until something writes one; the panel's first edit is that write. */
  private seatLocalPlayer(scene: MapScene, playerId: string): void {
    if (playerId !== this._localPlayerId || !isRuntimeModeActive(scene)) return
    SessionState.get(scene, GameSaveStateComponent)?.playerRecord(playerId)
  }

  /** Make a player hold exactly `qty` of an item — the Game memory panel's bag write. See {@link writeBagItem}. */
  setBagItem(playerId: string, itemId: string, qty: number): boolean {
    const scene = this.activeMapScene()
    if (scene) this.seatLocalPlayer(scene, playerId)
    return scene ? writeBagItem(this.events, scene, scene.items, playerId, itemId, qty) : false
  }

  /** Make a player hold exactly `amount` gold. See {@link writeGold}. */
  setGold(playerId: string, amount: number): boolean {
    const scene = this.activeMapScene()
    if (scene) this.seatLocalPlayer(scene, playerId)
    return scene ? writeGold(this.events, scene, playerId, amount) : false
  }

  /** Put an item into a slot, or empty the slot for `null`. See {@link writeEquipped}. */
  setEquipped(playerId: string, slot: SlotId, itemId: string | null): boolean {
    const scene = this.activeMapScene()
    if (scene) this.seatLocalPlayer(scene, playerId)
    return scene ? writeEquipped(this.events, scene, scene.items, playerId, slot, itemId) : false
  }

  /** Current runtime-mode state on the active scene (`false` if no scene). */
  isRuntimeMode(): boolean {
    const scene = this.activeMapScene()
    return scene ? isRuntimeModeActive(scene) : false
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
   */
  refreshTileSolidsForSpriteSet(spriteSetId: string): void {
    const scene = this.activeMapScene()
    if (!scene) return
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
    this.events.emit(EngineEvent.POINTER_LONG_PRESS, { screenPos: { x: screenX, y: screenY } })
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

  private setStatus(status: EngineStatus): void {
    if (this.status === status) return
    this.logger.info(`Engine status changed from ${this.status} to ${status}`)
    this.status = status
    this.events.emit(EngineEvent.STATUS_CHANGED, { status })
  }
}

/** The tile an actor's feet are on, in the snapshot's `{ x, y }` shape. */
function footTile(actor: Actor, tileWidth: number, tileHeight: number): { x: number; y: number } {
  const { tileX, tileY } = actorTile(actor.pos.x, actor.pos.y, actorFootOffset(actor), tileWidth, tileHeight)
  return { x: tileX, y: tileY }
}
