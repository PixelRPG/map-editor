import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import GObject from '@girs/gobject-2.0'
import Gtk from '@girs/gtk-4.0'
import { WebGLBridge } from '@gjsify/webgl'
import {
  type ActiveZone,
  type EditHistories,
  type HistoryStep,
  type EditorTool,
  type EditorViewFlags,
  EMPTY_VIEWPORT_INSET,
  EngineEvent,
  type EngineEventMap,
  EngineStatus,
  Engine as ExcaliburEngine,
  formatError,
  type LayerData,
  type LayerPlane,
  type MapMood,
  type MapMusic,
  type MissingPicture,
  type Onlooker,
  type PlayLine,
  type PlayerOptions,
  normalizeViewportInset,
  type OpenSaveStore,
  type ProjectLoadOptions,
  type RunStart,
  type SaveFile,
  SaveLoadFailure,
  type SaveSlotId,
  type SlotId,
  type Seat,
  type SpriteSetData,
  type TerrainAddress,
  type TileStamp,
  type UiRect,
  type ViewportInset,
  type WayOut,
} from '@pixelrpg/engine'
import { Color, EventEmitter, type Subscription, Vector } from 'excalibur'
import { gettext as _ } from 'gettext'
import { lastPressWasFinger } from '../../utils/input-kind.ts'
import { pointIn } from '../../utils/point-in.ts'
import { releaseGestures } from '../../utils/release-gestures.ts'
import { SignalScope } from '../../utils/signal-scope.ts'
import type { MapSpot } from '../editor/atlas-camera.ts'
import { type CanvasBridge, createCanvasBridge, readFramebufferPng } from './canvas-bridge.ts'
import { forwardEngineEvents } from './engine-events.ts'
import { defaultFrameProbePath, installFrameProbe } from './frame-probe.ts'
import { attachControlTouch } from './control-touch.ts'
import { stampEventTimes } from './event-times.ts'
import { keepTypingBeside } from './keep-typing.ts'
import { attachLongPress } from './long-press.ts'
import { attachMultiFingerTap } from './multi-finger-tap.ts'
import { friendsSounds } from './friends-sounds.disk.ts'
import { restWhenStill, watchInput } from './rest-when-still.ts'
import { attachPinchZoom } from './pinch-zoom.ts'
import { hasTouchscreen, watchHand } from './touch-seen.ts'
import { EngineUnavailableError } from './engine-unavailable.error.ts'
import Template from './engine.blp'

/**
 * Scratchpad backdrop colors from the design's `adwaita/theme.css`
 * `--scratchpad-b` token (the lighter of the two stripe colours, used
 * as a solid fallback while GLArea alpha compositing is unreliable on
 * this stack). Re-paint inside the Excalibur clear so the area around
 * the map matches the editor scratchpad instead of opaque white.
 */
const SCRATCHPAD_BG_LIGHT = Color.fromHex('#ededed')
const SCRATCHPAD_BG_DARK = Color.fromHex('#232328')

/**
 * How long `loadProject` / `loadMap` wait for the canvas to come up
 * before reporting failure. Generous — GL init on a cold, software-
 * rendered stack is slow — but finite, because the alternative is a call
 * that never returns and a scene editor that never recovers.
 */
const READY_TIMEOUT_MS = 20_000

export namespace Engine {
  export type ConstructorProps = Partial<Adw.Bin.ConstructorProps>

  export interface SignalProps {
    ready: []
    [EngineEvent.STATUS_CHANGED]: [EngineStatus]
    [EngineEvent.PROJECT_LOADED]: [string]
    [EngineEvent.MAP_LOADED]: [string]
    [EngineEvent.ERROR]: [string]
  }
}

/**
 * The {@link Engine.SignalProps} tuple map as a signal-signature map, so
 * `SignalMethods` can type `connect`/`emit` from the one declaration the
 * `registerClass` block already has to keep in sync with.
 *
 * `@girs` 5 dropped the permissive `connect(signal: string, …)` overload
 * every generated class carried, so a class that registers its own signals
 * now has to spell them out — `SignalMethods` refines the inherited method
 * rather than replacing it at run time.
 */
export interface EngineSignals extends Adw.Bin.SignalSignatures {
  ready: () => void
  [EngineEvent.STATUS_CHANGED]: (status: EngineStatus) => void
  [EngineEvent.PROJECT_LOADED]: (payload: string) => void
  [EngineEvent.MAP_LOADED]: (payload: string) => void
  [EngineEvent.ERROR]: (detail: string) => void
}

/** The page around the map, where zooming out leads. */
export interface MapWayOut extends Pick<WayOut, 'mayLeave'> {
  /** The hand came to the border or over it; a pinch with the `fingers` around this point of the window. */
  came(at: 'reached' | 'through', fingers: { x: number; y: number } | null): void
}

/** The pointer over a thing the mouse can move, and while it moves one. */
const GRIP_CURSORS = { none: null, open: 'grab', closed: 'grabbing' } as const

/**
 * GJS engine widget.
 *
 * Hosts a gjsify WebGLBridge (WebGL 2, via Gtk.GLArea) and instantiates
 * the in-process Excalibur engine directly on its canvas. Falls back to
 * Canvas2DBridge (Cairo) if WebGL initialization fails.
 */
export class Engine extends Adw.Bin {
  private declare _canvasContainer: Gtk.Box

  private _widget: CanvasBridge | null = null
  private _excalibur: ExcaliburEngine | null = null
  private _ready = false
  private _excaliburSubscriptions: Subscription[] = []
  private _viewportInset: ViewportInset = EMPTY_VIEWPORT_INSET
  /** Lets the engine rest while nothing moves; what comes from outside of it wakes it. */
  private _rest: { wake(): void; close(): void } | null = null
  private _inputWatcher: Gtk.EventControllerLegacy | null = null
  private _closeRequestHandlerId = 0
  /**
   * The window the `close-request` handler is attached to. Tracked
   * alongside the id because a re-root gives the widget a DIFFERENT
   * toplevel — releasing against `get_root()` at teardown time would
   * aim the disconnect at the wrong window and leave the old one
   * holding a handler that outlives this widget.
   */
  private _closeRequestRoot: Gtk.Window | null = null
  /** `notify::dark` on the global `Adw.StyleManager`; released in `_teardown`. */
  private _styleManagerHandlerId = 0
  /** `notify::gtk-enable-animations` on the global `Gtk.Settings`; released in `_teardown`. */
  private _animationsHandlerId = 0
  /**
   * Handlers waiting for `ready`. Scoped rather than self-disconnecting
   * so a widget torn down before the engine starts still releases them
   * (see {@link SignalScope.connectUntil}).
   */
  private _readyWaiters = new SignalScope()
  /**
   * `reject` side of every pending {@link _waitForReady}. Teardown and a
   * failed start settle these: a promise left pending forever strands
   * its caller with nothing to report and no reason to rebuild.
   */
  private _readyRejectors: Array<(reason: Error) => void> = []
  /**
   * `reject` side of every engine operation already PAST `ready` —
   * `loadProject`, `loadMap`, `start`, `stop`.
   *
   * {@link _waitForReady} only covers callers still waiting for the
   * canvas. Teardown stops Excalibur mid-flight, and a loader that was
   * stopped never calls back, so an operation that had already started
   * stayed pending for the rest of the process. Through
   * `EngineController`'s serial queue that wedged every later map open
   * behind it: leaving the map editor while its project was still
   * loading meant the editor never opened a map again, with nothing
   * logged. Same doctrine as {@link _failStart} — never strand a caller.
   */
  private _inflightRejectors: Array<(reason: Error) => void> = []
  private _teardownComplete = false
  /** Why the engine can never become ready, once that is known. */
  private _startFailure: string | null = null

  /** Whether a Live Run is in progress. */
  private _playing = false
  private _hasTouchscreen = false
  /** What this window was pressed with last, `null` before that. */
  private _playsByFinger: boolean | null = null
  /** Reports those presses; on the toplevel, see {@link _watchTouch}. */
  private _touchWatcher: Gtk.EventController | null = null

  public status: EngineStatus = EngineStatus.INITIALIZING
  public readonly events = new EventEmitter<EngineEventMap>()

  static {
    GObject.registerClass(
      {
        GTypeName: 'Engine',
        Template,
        InternalChildren: ['canvasContainer'],
        Signals: {
          ready: {},
          [EngineEvent.STATUS_CHANGED]: {
            param_types: [GObject.TYPE_STRING],
          },
          [EngineEvent.PROJECT_LOADED]: {
            param_types: [GObject.TYPE_STRING],
          },
          [EngineEvent.MAP_LOADED]: {
            param_types: [GObject.TYPE_STRING],
          },
          [EngineEvent.ERROR]: {
            param_types: [GObject.TYPE_STRING],
          },
        },
      },
      Engine,
    )
  }

  declare connect: GObject.SignalMethods<this, EngineSignals>['connect']
  declare connect_after: GObject.SignalMethods<this, EngineSignals>['connect_after']
  declare emit: GObject.SignalMethods<this, EngineSignals>['emit']

  /**
   * Create the canvas bridge and start the engine on it. Idempotent.
   * Throws on a widget that has already been torn down — reviving one is
   * not possible (its GL context is gone), and returning quietly would
   * park the caller's next `loadProject` on a `ready` that can never fire.
   */
  public async initialize(): Promise<void> {
    if (this._teardownComplete) throw new EngineUnavailableError('engine widget was disposed')
    if (this._widget) return
    this._startWithWidget(false)
  }

  public async loadProject(projectPath: string, options?: ProjectLoadOptions): Promise<void> {
    await this._waitForReady()
    await this._untilTeardown(this._excalibur!.loadProject(projectPath, options))
  }

  public async loadMap(mapId: string): Promise<void> {
    await this._waitForReady()
    await this._untilTeardown(this._excalibur!.loadMap(mapId))
  }

  /** Forward to `Engine.currentMapId` — which map the engine has live, if any. */
  public get currentMapId(): string | null {
    return this._excalibur?.currentMapId ?? null
  }

  public async start(): Promise<void> {
    await this._waitForReady()
    await this._untilTeardown(this._excalibur!.start())
  }

  public async stop(): Promise<void> {
    await this._waitForReady()
    await this._untilTeardown(this._excalibur!.stop())
  }

  /** Forward to `Engine.setActiveTool` — writes to the session-singleton. */
  public setActiveTool(tool: EditorTool): void {
    this._excalibur?.setActiveTool(tool)
  }

  /** Forward to `Engine.setActiveTile` — writes the global sprite id (with `firstGid`) to the singleton. */
  public setActiveTile(spriteId: number): void {
    this._excalibur?.setActiveTile(spriteId)
  }

  /** Forward to `Engine.setActiveStamp` — arms a whole block of tiles as the brush. */
  public setActiveStamp(stamp: TileStamp): void {
    this._excalibur?.setActiveStamp(stamp)
  }

  /** Forward to `Engine.setActiveTerrain` — arms a terrain brush, `null` disarms. */
  public setActiveTerrain(address: TerrainAddress | null): void {
    this._excalibur?.setActiveTerrain(address)
  }

  /** Forward to `Engine.setObjectBrush` — the library entity id the object tool stamps. */
  public setObjectBrush(defId: string | null): void {
    this._excalibur?.setObjectBrush(defId)
  }

  /** Forward to `Engine.setActiveZone` — the tools draw zones while one is set. */
  public setActiveZone(zone: ActiveZone | null): void {
    this._excalibur?.setActiveZone(zone)
  }

  /** Forward to `Engine.getActiveZone`. */
  public getActiveZone(): ActiveZone | null {
    return this._excalibur?.getActiveZone() ?? null
  }

  /** Forward to `Engine.onActiveZoneChanged`; `false` while the engine is not up. */
  public onActiveZoneChanged(cb: (zone: ActiveZone | null) => void): boolean {
    if (!this._excalibur) return false
    const dispose = this._excalibur.onActiveZoneChanged(cb)
    this._excaliburSubscriptions.push({ close: dispose })
    return true
  }

  /** Forward to `Engine.addZone` — one undoable `EditZoneCommand`. */
  public addZone(name: string): string | null {
    return this._excalibur?.addZone(name) ?? null
  }

  /** Forward to `Engine.editZone` — one undoable `EditZoneCommand`. */
  public editZone(zoneId: string, change: { name?: string; music?: MapMusic | null; mood?: MapMood | null }): boolean {
    return this._excalibur?.editZone(zoneId, change) ?? false
  }

  /** Forward to `Engine.removeZone` — one undoable `EditZoneCommand`. */
  public removeZone(zoneId: string): boolean {
    return this._excalibur?.removeZone(zoneId) ?? false
  }

  /** Forward to `Engine.setActiveLayer` — sets the layer used for tile painting. */
  public setActiveLayer(layerId: string): void {
    this._excalibur?.setActiveLayer(layerId)
  }

  /** Forward to `Engine.setSelectedPlacements`. */
  public setSelectedPlacements(placementIds: readonly string[]): void {
    this._excalibur?.setSelectedPlacements(placementIds)
  }

  /** Forward to `Engine.getSelectedPlacements`. */
  public getSelectedPlacements(): string[] {
    return this._excalibur?.getSelectedPlacements() ?? []
  }

  /** Forward to `Engine.frameMap` — centre and fit the active map. */
  public frameMap(): boolean {
    return this._excalibur?.frameMap() ?? false
  }

  /** Forward to `Engine.resetZoom`; in a run the zoom that fits the window. */
  public resetZoom(): void {
    if (!this.stepPlayZoom(0)) this._excalibur?.resetZoom()
  }

  /** Forward to `Engine.goToPlacement`: marks the thing, and goes there if it is out of sight. */
  public goToPlacement(placementId: string): boolean {
    return this._excalibur?.goToPlacement(placementId) ?? false
  }

  /**
   * Forward to `Engine.setViewportInset` — which canvas edges the host's
   * chrome covers (the phone sheet at Half).
   *
   * Remembered on the widget as well, because the detent can settle
   * while the Excalibur engine is still initialising and an inset
   * dropped then would only resurface at the next drag.
   */
  public setViewportInset(inset: Partial<ViewportInset> | null | undefined): void {
    this._viewportInset = normalizeViewportInset(inset)
    this._pushInsets()
  }

  /** Forward to `Engine.showTilesOf`. */
  public showTilesOf(spriteSetId: string): string | null {
    return this._excalibur?.showTilesOf(spriteSetId) ?? null
  }

  /** Forward to `Engine.openAtPlacement`; `false` while the engine is not up. */
  public openAtPlacement(placementId: string): boolean {
    return this._excalibur?.openAtPlacement(placementId) ?? false
  }

  /**
   * Show a spot of the map that just opened in its place in the window; `false` while the engine is not up.
   * `covers`: whether another page still fades away over it.
   */
  public openAtSpot(spot: MapSpot, covers?: () => boolean): boolean {
    const root = this.get_root() as Gtk.Widget | null
    const at = root && this._widget && pointIn(root, this._widget, spot.at)
    return (at && this._excalibur?.openAtSpot({ ...spot, at }, covers)) ?? false
  }

  /** Look at a spot of the map while another page still covers it; `false` while the engine is not up. */
  public lookAtSpot(spot: MapSpot): boolean {
    const root = this.get_root() as Gtk.Widget | null
    const at = root && this._widget && pointIn(root, this._widget, spot.at)
    const isDone = (at && this._excalibur?.lookAtSpot({ ...spot, at })) ?? false
    if (isDone) this._rest?.wake()
    return isDone
  }

  /** Forward to `Engine.isMapDrawn`. */
  public isMapDrawn(): boolean {
    return this._excalibur?.isMapDrawn() ?? false
  }

  /** Call `cb` after every frame, until the answer is called; `null` while the engine is not up. */
  public onFrame(cb: () => void): (() => void) | null {
    const frames = this._excalibur?.excalibur.on('postframe', cb)
    return frames ? () => frames.close() : null
  }

  private _wayOut: MapWayOut | null = null

  /** Forward to `Engine.setWayOut`; kept here because the engine is created lazily. */
  public setWayOut(way: MapWayOut | null): void {
    this._wayOut = way
    this._excalibur?.setWayOut(way && { mayLeave: () => way.mayLeave(), came: (at) => way.came(at, null) })
  }

  /** {@link PinchZoomHost.borderOut}. */
  public borderOut(): number | null {
    return this._excalibur?.borderOut() ?? null
  }

  /** {@link PinchZoomHost.cameToBorder}. */
  public cameToBorder(at: 'reached' | 'through', x: number, y: number): void {
    const root = this.get_root() as Gtk.Widget | null
    this._wayOut?.came(at, root && this._widget && pointIn(this._widget, root, { x, y }))
  }

  /** Forward to `Engine.stepZoom`; in a run one step of its own. */
  public stepZoom(steps: number, held = false): void {
    if (!this.stepPlayZoom(steps)) this._excalibur?.stepZoom(steps, held)
  }

  /** Forward to `Engine.swallowWheel`. */
  public swallowWheel(): void {
    this._excalibur?.swallowWheel()
  }

  /** What lies in the middle of the canvas, for the page one goes back to; `null` without a map. */
  public getSpot(): MapSpot | null {
    const view = this.getCameraView()
    const root = this.get_root() as Gtk.Widget | null
    const canvas = this._widget
    if (!view || !root || !canvas) return null
    const at = pointIn(canvas, root, { x: canvas.get_width() / 2, y: canvas.get_height() / 2 })
    return at && { ...view, at }
  }

  /** Forward to `Engine.uncoverPlacement`. */
  public uncoverPlacement(placementId: string): (() => void) | null {
    return this._excalibur?.uncoverPlacement(placementId) ?? null
  }

  /** Forward to `Engine.onSelectionChanged`; `false` while the engine is not up. */
  public onSelectionChanged(cb: (placementIds: string[]) => void): boolean {
    if (!this._excalibur) return false
    this._excaliburSubscriptions.push({ close: this._excalibur.onSelectionChanged(cb) })
    return true
  }

  /** The sheet covers the map for the camera and the text box of a run alike. */
  private _pushInsets(): void {
    this._excalibur?.setViewportInset(this._viewportInset)
    this._excalibur?.setUiInset({ bottom: this._viewportInset.bottom })
  }

  /** Undo the most recent editor command and show where. `null` if there was none. */
  public undo(): HistoryStep | null {
    return this._excalibur?.stepByHand('undo') ?? null
  }

  /** Redo the next command in the stack and show where. `null` if there was none. */
  public redo(): HistoryStep | null {
    return this._excalibur?.stepByHand('redo') ?? null
  }

  public canUndo(): boolean {
    return this._excalibur?.canUndo() ?? false
  }

  public canRedo(): boolean {
    return this._excalibur?.canRedo() ?? false
  }

  /**
   * Subscribe to undo-stack changes on the underlying engine. The
   * disposer is added to {@link _excaliburSubscriptions} so it is
   * automatically released on `vfunc_unmap` alongside the other
   * engine-scoped subscriptions; callers do not need to track it.
   *
   * Returns `true` when the subscription was attached, `false` when
   * the engine is not running yet (caller should retry once the
   * engine is ready).
   */
  public onUndoStackChanged(cb: (state: { canUndo: boolean; canRedo: boolean }) => void): boolean {
    if (!this._excalibur) return false
    const dispose = this._excalibur.onUndoStackChanged(cb)
    this._excaliburSubscriptions.push({ close: dispose })
    return true
  }

  /**
   * Forward to `Engine.setLayerVisible` — dispatches an undoable
   * `SetLayerVisibilityCommand` (graphics rebuild + collab sync ride
   * the command). The widget relays the resulting
   * `LAYER_FLAG_CHANGED` on {@link events} for UI mirroring.
   */
  public setLayerVisible(layerId: string, visible: boolean): boolean {
    return this._excalibur?.setLayerVisible(layerId, visible) ?? false
  }

  /** Forward to `Engine.setObjectsVisible` — global show/hide for object placements. */
  public setObjectsVisible(visible: boolean): void {
    this._excalibur?.setObjectsVisible(visible)
  }

  /** Forward to `Engine.setShowGrid` — toggles Excalibur's debug grid lines. */
  public setShowGrid(showGrid: boolean): void {
    this._excalibur?.setShowGrid(showGrid)
  }

  /** Forward to `Engine.setDimInactiveLayers` — toggles non-active-layer dimming. */
  public setDimInactiveLayers(dimInactiveLayers: boolean): void {
    this._excalibur?.setDimInactiveLayers(dimInactiveLayers)
  }

  /** Forward to `Engine.setShowWalls` — toggles the wall hatching overlay. */
  public setShowWalls(showWalls: boolean): void {
    this._excalibur?.setShowWalls(showWalls)
  }

  /** Forward to `Engine.setShowBeginning`. */
  public setShowBeginning(showBeginning: boolean): void {
    this._excalibur?.setShowBeginning(showBeginning)
  }

  /** Forward to `Engine.getEditorViewFlags`. */
  public getEditorViewFlags(): EditorViewFlags {
    return (
      this._excalibur?.getEditorViewFlags() ?? {
        showGrid: false,
        dimInactiveLayers: false,
        objectsVisible: true,
        showWalls: false,
        showBeginning: false,
      }
    )
  }

  /** Forward to `Engine.restart` — what ↺ Restart does. `false` when none began. */
  public async restart(start?: RunStart): Promise<boolean> {
    const begun = (await this._excalibur?.restart(start)) ?? false
    if (begun) this._setPlaying(true)
    return begun
  }

  /** Forward to `Engine.loadSave`. */
  public async loadSave(file: SaveFile, slotId?: SaveSlotId, start?: RunStart): Promise<SaveLoadFailure | null> {
    if (!this._excalibur) return SaveLoadFailure.NoProject
    const failure = await this._excalibur.loadSave(file, slotId, start)
    if (failure === null) this._setPlaying(true)
    return failure
  }

  /** Forward to `Engine.loadSlot` — "Load" in the Game memory panel. */
  public async loadSlot(slotId: SaveSlotId): Promise<SaveLoadFailure | null> {
    if (!this._excalibur) return SaveLoadFailure.NoProject
    const failure = await this._excalibur.loadSlot(slotId)
    if (failure === null) this._setPlaying(true)
    return failure
  }

  /** Ask the running game to save itself; `RuntimeSnapshot.saves` has the answer after `SAVE_SLOTS_READ`. */
  public requestSave(slotId: SaveSlotId): void {
    this._excalibur?.mapEvents?.emit(EngineEvent.SAVE_REQUESTED, { slotId })
  }

  private _openSaveStore: OpenSaveStore | null = null

  /** Forward to `Engine.setSaveStore`; kept here because the engine is created lazily. */
  public setSaveStore(open: OpenSaveStore | null): void {
    this._openSaveStore = open
    this._excalibur?.setSaveStore(open)
  }

  /** Forward to `Engine.buildInRun`: the tools come into the run that is on, or go again. */
  public buildInRun(isBuilding: boolean): void {
    this._excalibur?.buildInRun(isBuilding)
    this._setPlaying(this.isPlayedHere())
  }

  /** Forward to `Engine.holdWorld`. */
  public holdWorld(isHeld: boolean): boolean {
    return this._excalibur?.holdWorld(isHeld) ?? false
  }

  /** Forward to `Engine.isWorldHeld`. */
  public isWorldHeld(): boolean {
    return this._excalibur?.isWorldHeld() ?? false
  }

  /** Forward to `Engine.isRunOver`. */
  public isRunOver(): boolean {
    return this._excalibur?.isRunOver() ?? false
  }

  /** Forward to `Engine.isMapOfRun`. */
  public isMapOfRun(mapId: string): boolean {
    return this._excalibur?.isMapOfRun(mapId) ?? true
  }

  /** Forward to `Engine.friendsLeft`. */
  public friendsLeft(): void {
    this._excalibur?.friendsLeft()
  }

  /** Forward to `Engine.setRuntimeMode` — toggles editor ↔ playtest. */
  public setRuntimeMode(active: boolean, start?: RunStart): void {
    this._excalibur?.setRuntimeMode(active, start)
    this._setPlaying(active)
  }

  /** Forward to `PlayTogether.playAlong`: from now on this is the run at the other end of `line`. `null` without an engine. */
  public playAlong(line: PlayLine): Onlooker | null {
    const onlooker = this._excalibur?.together.playAlong(line) ?? null
    if (onlooker) this._setPlaying(true)
    return onlooker
  }

  /** Forward to `Engine.seats` — who plays at this device, and with what. */
  public get seats(): readonly Seat[] {
    return this._excalibur?.seats ?? []
  }

  private _setPlaying(playing: boolean): void {
    this._playing = playing
    this._describeCanvas()
  }

  /** What a screen reader says when the keys get to the canvas, and how one gets out again. */
  private _describeCanvas(): void {
    this._widget?.update_property(
      [Gtk.AccessibleProperty.LABEL, Gtk.AccessibleProperty.DESCRIPTION],
      this._playing
        ? [_('Game'), _('Tab leads out of the game.')]
        : [_('Map'), _('The arrow keys go from tile to tile, Enter uses the tool, Tab leads out of the map.')],
    )
  }

  /** {@link PinchZoomHost.isPlaying}. */
  public isPlaying(): boolean {
    return this._playing
  }

  private _canQuit = false

  /** Forward to `Engine.setCanQuit`; kept here because the engine is created lazily. */
  public setCanQuit(canQuit: boolean): void {
    this._canQuit = canQuit
    this._excalibur?.setCanQuit(canQuit)
  }

  private _coveredAreas: readonly UiRect[] = []

  /** Forward to `Engine.setCoveredAreas`; kept here because the engine is created lazily. */
  public setCoveredAreas(rects: readonly UiRect[]): void {
    this._coveredAreas = rects
    this._excalibur?.setCoveredAreas(rects)
  }

  /** {@link ControlTouchHost.ownsFingers}. */
  public ownsFingers(points: ReadonlyArray<{ x: number; y: number }>): boolean {
    return this._excalibur?.ownsFingers(points) ?? false
  }

  /** Forward to `Engine.projectChanged` — the host edited the project it handed over. */
  public projectChanged(): void {
    this._excalibur?.projectChanged()
  }

  /** Forward to `Engine.mapAirChanged` — the host gave a map other music or another mood. */
  public mapAirChanged(mapId: string): void {
    this._excalibur?.mapAirChanged(mapId)
  }

  /** Forward to `Engine.mapSheetsChanged` — the host gave a map another sheet to draw from, or took one away. */
  public mapSheetsChanged(mapId: string): void {
    this._excalibur?.mapSheetsChanged(mapId)
  }

  /** Forward to `Engine.spriteSetsChanged` — a sheet came to the project or left it, or `latest` answers what the one called `id` says now. */
  public spriteSetsChanged(id?: string, latest?: () => SpriteSetData | undefined): void {
    void this._excalibur?.spriteSetsChanged(id, latest)
  }

  /** Forward to `Engine.pictureChanged`: somebody drew on a picture of this sheet. */
  public pictureChanged(...sheet: Parameters<ExcaliburEngine['pictureChanged']>): void {
    void this._excalibur?.pictureChanged(...sheet)
  }

  /** Forward to `Engine.leaveMenu`. */
  public leaveMenu(): void {
    this._excalibur?.leaveMenu()
  }

  /** Forward to `Engine.missingPictures`. */
  public missingPictures(): MissingPicture[] {
    return this._excalibur?.missingPictures() ?? []
  }

  /** Forward to `Engine.retryMissingPictures`. */
  public async retryMissingPictures(): Promise<boolean> {
    return (await this._excalibur?.retryMissingPictures()) ?? false
  }

  /** Forward to `Engine.skipScene`. */
  public skipScene(): void {
    this._excalibur?.skipScene()
  }

  /** Forward to `Engine.leaveQuestion`. */
  public leaveQuestion(): void {
    this._excalibur?.leaveQuestion()
  }

  /**
   * Forward to `Engine.stepPlayZoom`; `false` outside a run.
   *
   * No zoom is reported back: the OSD learns the new figure from
   * {@link onCameraZoomChanged}, which watches the camera itself, so a
   * zoom the engine chose and one someone pinched arrive the same way.
   */
  public stepPlayZoom(direction: number): boolean {
    return this._excalibur?.stepPlayZoom(direction) ?? false
  }

  /** Kept here because the Excalibur engine is created lazily, after the host chose. */
  private _playerOptions: PlayerOptions | undefined

  /** Forward to `Engine.setPlayerOptions` — how the person here plays. */
  public setPlayerOptions(options: PlayerOptions | undefined): void {
    this._playerOptions = options
    this._excalibur?.setPlayerOptions(options)
  }

  /** Kept here for the same reason as {@link _playerOptions}: the engine is created lazily. */
  private _editHistories: EditHistories | undefined

  /** Forward to `Engine.setEditHistories`: where the undo steps of the open project are kept. */
  public setEditHistories(histories: EditHistories): void {
    this._editHistories = histories
    this._excalibur?.setEditHistories(histories)
  }

  /** Kept here for the same reason as {@link _playerOptions}: the engine is created lazily. */
  private _localPlayerId: string | undefined

  /** Forward to `Engine.setLocalPlayerId` — who the person here is in the save record. */
  public setLocalPlayerId(playerId: string | undefined): void {
    this._localPlayerId = playerId
    this._excalibur?.setLocalPlayerId(playerId)
  }

  /** Kept here for the same reason as {@link _playerOptions}: the engine is created lazily. */
  private _soundAssetRoot: string | undefined

  /** Forward to `Engine.setSoundAssetRoot` — where `builtin:` sounds are found. */
  public setSoundAssetRoot(root: string | undefined): void {
    this._soundAssetRoot = root
    this._excalibur?.setSoundAssetRoot(root)
  }

  /** Forward to `Engine.setFlag` — the Game memory panel's write. */
  public setFlag(flag: string, value: boolean | number | string, thing?: string): boolean {
    return this._excalibur?.setFlag(flag, value, thing) ?? false
  }

  /** Forward to `Engine.setBagItem` — the Game memory panel's bag write. */
  public setBagItem(playerId: string, itemId: string, qty: number): boolean {
    return this._excalibur?.setBagItem(playerId, itemId, qty) ?? false
  }

  /** Forward to `Engine.setGold`. */
  public setGold(playerId: string, amount: number): boolean {
    return this._excalibur?.setGold(playerId, amount) ?? false
  }

  /** Forward to `Engine.setEquipped`. */
  public setEquipped(playerId: string, slot: SlotId, itemId: string | null): boolean {
    return this._excalibur?.setEquipped(playerId, slot, itemId) ?? false
  }

  private _frameProbeStop: (() => void) | null = null
  private _frameProbePath: string | null = null

  /** The file the frame probe is writing to, or `null` while it is off. */
  public get frameProbePath(): string | null {
    return this._frameProbeStop ? this._frameProbePath : null
  }

  /**
   * Turn the frame probe on or off at run time (the Game memory panel's
   * "For experts" switch). `PIXELRPG_FRAME_PROBE` still starts it at
   * launch and names the file; with no variable set the file is
   * {@link defaultFrameProbePath}. Returns the file now written to.
   */
  public setFrameProbe(on: boolean): string | null {
    if (!on) {
      this._stopFrameProbe()
      return null
    }
    if (!this._frameProbeStop) this._startFrameProbe(GLib.getenv('PIXELRPG_FRAME_PROBE') ?? defaultFrameProbePath())
    return this.frameProbePath
  }

  private _startFrameProbe(path: string | null): void {
    if (!this._excalibur || !path || this._frameProbeStop) return
    const stop = installFrameProbe(this._excalibur.excalibur, path)
    if (!stop) return
    this._frameProbePath = path
    this._frameProbeStop = stop
    this._excaliburSubscriptions.push({ close: () => this._stopFrameProbe() })
  }

  private _stopFrameProbe(): void {
    const stop = this._frameProbeStop
    this._frameProbeStop = null
    stop?.()
  }

  /** Forward to `Engine.getRuntimeSnapshot`. */
  public getRuntimeSnapshot(): ReturnType<ExcaliburEngine['getRuntimeSnapshot']> {
    return this._excalibur?.getRuntimeSnapshot() ?? null
  }

  /** Forward to `Engine.isWorldAlive`. */
  public isWorldAlive(): boolean {
    return this._excalibur?.isWorldAlive() ?? false
  }

  /** Forward to `Engine.isPlayedHere`. */
  public isPlayedHere(): boolean {
    return this._excalibur?.isPlayedHere() ?? false
  }

  /** Forward to `Engine.areToolsHere`. */
  public areToolsHere(): boolean {
    return this._excalibur?.areToolsHere() ?? false
  }

  /** Forward — refreshes `tile.solid` on every placement of a sprite definition. */
  public refreshTileSolidsForSprite(spriteSetId: string, spriteId: number): void {
    this._excalibur?.refreshTileSolidsForSprite(spriteSetId, spriteId)
  }

  /** Forward — refreshes `tile.solid` on every placement of ANY sprite of a set. */
  public refreshTileSolidsForSpriteSet(spriteSetId: string, sheet?: SpriteSetData | null): void {
    this._excalibur?.refreshTileSolidsForSpriteSet(spriteSetId, sheet)
  }

  /**
   * Subscribe to view-flag changes. Disposer is captured into
   * {@link _excaliburSubscriptions} so unmap releases it.
   */
  public onEditorViewModeChanged(cb: (flags: EditorViewFlags) => void): boolean {
    if (!this._excalibur) return false
    const dispose = this._excalibur.onEditorViewModeChanged(cb)
    this._excaliburSubscriptions.push({ close: dispose })
    return true
  }

  /**
   * Forward to `Engine.setLayerLocked` — dispatches an undoable
   * `SetLayerLockedCommand` (collab sync rides the command); no
   * render change.
   */
  public setLayerLocked(layerId: string, locked: boolean): boolean {
    return this._excalibur?.setLayerLocked(layerId, locked) ?? false
  }

  /**
   * Forward to `Engine.addLayer` — dispatches an undoable
   * `AddLayerCommand` (collab sync rides the command). The host
   * re-populates its Layers tab + persists after this returns.
   */
  public addLayer(layer: LayerData): boolean {
    return this._excalibur?.addLayer(layer) ?? false
  }

  /**
   * Forward to `Engine.renameLayer` — dispatches an undoable
   * `RenameLayerCommand` (collab sync rides the command). The widget
   * relays the resulting `LAYER_LIST_CHANGED` on {@link events}, since
   * the Layers page shows the name.
   */
  public renameLayer(layerId: string, name: string): boolean {
    return this._excalibur?.renameLayer(layerId, name) ?? false
  }

  /**
   * Forward to `Engine.duplicateLayer` — one undoable
   * `DuplicateLayerCommand` carrying the original's tiles + placements.
   * The caller owns the copy's id + name (the maker's id vocabulary).
   */
  public duplicateLayer(layerId: string, copy: Pick<LayerData, 'id' | 'name'>): boolean {
    return this._excalibur?.duplicateLayer(layerId, copy) ?? false
  }

  /** Forward to `Engine.usedLayerIds`: what a new layer must not be called. */
  public usedLayerIds(): ReadonlySet<string> {
    return this._excalibur?.usedLayerIds() ?? new Set()
  }

  /**
   * Forward to `Engine.removeLayer` — one undoable `RemoveLayerCommand`
   * carrying everything on the layer, which is what lets the host offer
   * "Undo" in a toast instead of a confirmation dialog. `false` for the
   * last remaining layer.
   */
  public removeLayer(layerId: string): boolean {
    return this._excalibur?.removeLayer(layerId) ?? false
  }

  /**
   * Forward to `Engine.reorderLayer` — dispatches an undoable
   * `ReorderLayerCommand` (collab sync rides the command). The widget
   * relays the resulting `LAYER_LIST_CHANGED` on {@link events}.
   */
  public reorderLayer(layerId: string, index: number): boolean {
    return this._excalibur?.reorderLayer(layerId, index) ?? false
  }

  /** Forward to `Engine.setLayerPlane` — an undoable `SetLayerPlaneCommand`, optionally with a list position. */
  public setLayerPlane(layerId: string, plane: LayerPlane, index?: number): boolean {
    return this._excalibur?.setLayerPlane(layerId, plane, index) ?? false
  }

  /** Read whether a specific layer is locked on the active map. */
  public isLayerLocked(layerId: string): boolean {
    return this._excalibur?.isLayerLocked(layerId) ?? false
  }

  public get excalibur(): ExcaliburEngine | null {
    return this._excalibur
  }

  /**
   * Capture the engine canvas as PNG bytes by reading the WebGL
   * framebuffer at the end of the next frame: GTK's framebuffer is
   * bound only then, an out-of-frame `gl.readPixels` returns blanks.
   * No `Gtk.WidgetPaintable`, so it works while the window is occluded —
   * GTK keeps ticking mapped-but-covered windows. Resolves `null`
   * when no engine is running or no frame arrives within `timeoutMs`
   * (e.g. minimised/unmapped: no frame clock — callers fall back to
   * the widget-snapshot path).
   */
  public captureCanvasPng(timeoutMs = 1000): Promise<Uint8Array | null> {
    const excalibur = this._excalibur?.excalibur
    if (!excalibur) return Promise.resolve(null)
    return new Promise((resolve) => {
      const finish = (result: Uint8Array | null) => {
        clearTimeout(timer)
        excalibur.off('postframe', read)
        resolve(result)
      }
      // Not by the widget's `render`: its own handler answers that signal, so no later one hears of it.
      const read = () => {
        const gl = this._glContext()
        finish(gl ? readFramebufferPng(gl) : null)
      }
      const timer = setTimeout(() => finish(null), timeoutMs)
      excalibur.on('postframe', read)
      this._rest?.wake()
    })
  }

  /** The live WebGL context, or `null` when no GL engine is running. */
  private _glContext(): WebGL2RenderingContext | null {
    return (this._excalibur?.excalibur?.graphicsContext as unknown as { __gl?: WebGL2RenderingContext })?.__gl ?? null
  }

  /** Where the camera stands, or `null` without a map. */
  public getCameraView(): { x: number; y: number; zoom: number } | null {
    const camera = this._excalibur?.excalibur?.currentScene?.camera
    return camera ? { x: camera.pos.x, y: camera.pos.y, zoom: camera.zoom } : null
  }

  /** Put the camera back where {@link getCameraView} found it. */
  public setCameraView(view: { x: number; y: number; zoom: number }): void {
    const camera = this._excalibur?.excalibur?.currentScene?.camera
    if (!camera) return
    camera.x = view.x
    camera.y = view.y
    camera.zoom = view.zoom
  }

  /** Current camera zoom, or `null` if the engine isn't running yet. */
  public getCameraZoom(): number | null {
    const camera = this._excalibur?.excalibur?.currentScene?.camera
    return camera ? camera.zoom : null
  }

  /**
   * Set the camera zoom (no-op if the engine isn't running yet). A run only
   * knows whole steps, so there it goes one step towards `zoom`.
   */
  public setCameraZoom(zoom: number): void {
    const camera = this._excalibur?.excalibur?.currentScene?.camera
    if (!camera || zoom === camera.zoom) return
    if (!this.stepPlayZoom(zoom - camera.zoom)) camera.zoom = zoom
  }

  /**
   * Move the camera by a screen-pixel offset: the map follows the
   * fingers, so the camera travels the other way, and a screen pixel is
   * `1 / zoom` world units.
   *
   * Mirrors what `CameraControlSystem` does for a one-finger drag, but
   * the two-finger gesture cannot go through that path: the drag ends
   * when the second finger lands (`PointerGestureSystem`), so that only
   * one of the two moves the map.
   */
  public panCameraBy(screenDeltaX: number, screenDeltaY: number): void {
    const camera = this._excalibur?.excalibur?.currentScene?.camera
    if (!camera) return
    const zoom = camera.zoom || 1
    camera.pos = new Vector(camera.pos.x - screenDeltaX / zoom, camera.pos.y - screenDeltaY / zoom)
  }

  /**
   * Set the camera zoom while holding the world point under
   * (`screenX`, `screenY`) — widget-local pixels — in place.
   *
   * A camera whose `pos` is the viewport centre maps screen to world as
   * `pos + (screen − half) / zoom`. Keeping one world point fixed across
   * a zoom change therefore shifts `pos` by that offset times the
   * difference of the two reciprocals — no dependency on Excalibur's
   * per-frame camera transform, which has not been recomputed yet at the
   * moment this runs.
   */
  public zoomAboutPoint(zoom: number, screenX: number, screenY: number): void {
    const camera = this._excalibur?.excalibur?.currentScene?.camera
    const widget = this._widget
    if (!camera || !widget) return
    const previous = camera.zoom
    if (!(previous > 0) || !(zoom > 0) || previous === zoom) {
      if (camera) camera.zoom = zoom
      return
    }
    camera.zoom = zoom
    const offsetX = screenX - widget.get_allocated_width() / 2
    const offsetY = screenY - widget.get_allocated_height() / 2
    const reciprocalDelta = 1 / previous - 1 / zoom
    camera.pos = new Vector(camera.pos.x + offsetX * reciprocalDelta, camera.pos.y + offsetY * reciprocalDelta)
  }

  /**
   * Subscribe to camera-zoom changes. The callback fires after every
   * engine update tick, with the last zoom a run set by itself
   * (`Engine.playZoomCut`). Returns `true` if the subscription was
   * registered, `false` if the engine wasn't running yet.
   *
   * Subscriptions are auto-tracked alongside the other engine
   * subscriptions; no caller-side unsubscribe is needed within the
   * engine's lifetime.
   */
  public onCameraZoomChanged(cb: (zoom: number, cut: object | null) => void): boolean {
    const excalibur = this._excalibur?.excalibur
    if (!excalibur) return false
    this._excaliburSubscriptions.push(
      excalibur.on('postupdate', () => {
        const zoom = excalibur.currentScene?.camera?.zoom
        if (typeof zoom === 'number') cb(zoom, this._excalibur?.playZoomCut ?? null)
      }),
    )
    return true
  }

  /**
   * Subscribe to tile-granular pointer-position changes. Fires once
   * per tile crossing — see {@link ExcaliburEngine.onPointerTileChanged}
   * for semantics. Returns `true` if subscribed, `false` if the engine
   * hasn't started yet. Auto-cleaned alongside the other engine
   * subscriptions.
   */
  public onPointerTileChanged(cb: (event: { sceneId: string; tileX: number; tileY: number }) => void): boolean {
    const excalibur = this._excalibur
    if (!excalibur) return false
    const dispose = excalibur.onPointerTileChanged(cb)
    this._excaliburSubscriptions.push({ close: dispose })
    return true
  }

  /**
   * Repaint the Excalibur clear colour to match the current Adwaita
   * dark / light setting. Listens for `notify::dark` on the global
   * `Adw.StyleManager` so flipping the OS theme updates the canvas
   * background live.
   */
  private _applyScratchpadBackground(): void {
    const styleManager = Adw.StyleManager.get_default()
    const update = () => {
      const dark = styleManager.dark
      const colour = dark ? SCRATCHPAD_BG_DARK : SCRATCHPAD_BG_LIGHT
      // Set the ENGINE's backdrop, not Excalibur's clear colour directly:
      // every map load rewrites the clear colour, so a direct write only
      // held until the first map opened and the surround then cleared to
      // Excalibur's `Color.Transparent` — which is white at alpha 0.
      const engine = this._excalibur
      if (engine) engine.backdropColor = colour
    }
    update()
    // Track future theme switches; released in `_teardown`. Drop any
    // previous attachment first — this is the GLOBAL style manager, so
    // an overwritten handler id would pin this widget for the lifetime
    // of the process.
    if (this._styleManagerHandlerId) styleManager.disconnect(this._styleManagerHandlerId)
    this._styleManagerHandlerId = styleManager.connect('notify::dark', update)
  }

  /** Hand the desktop's animation setting to the engine, now and whenever it changes. */
  private _followAnimationSetting(): void {
    const settings = Gtk.Settings.get_default()
    if (!settings) return
    const update = () => this._excalibur?.setReducedMotion(!settings.gtk_enable_animations)
    update()
    if (this._animationsHandlerId) settings.disconnect(this._animationsHandlerId)
    this._animationsHandlerId = settings.connect('notify::gtk-enable-animations', update)
  }

  private _startWithWidget(useFallback: boolean): void {
    let child = this._canvasContainer.get_first_child()
    while (child) {
      this._canvasContainer.remove(child)
      child = this._canvasContainer.get_first_child()
    }

    // Size-propagation note: the bridge widget's natural width can be
    // wide (matches the WebGL framebuffer). The ScrolledWindow wrap
    // around `canvasContainer` in `engine.blp` detaches that min
    // from bubbling up to the ApplicationWindow — see
    // `docs/concepts/responsive-chrome.md` § "Size-propagation
    // hazards" for the full chain.
    const widget = createCanvasBridge(useFallback)
    widget.installGlobals()
    // Without a role of its own a screen reader has no words for it.
    widget.accessible_role = Gtk.AccessibleRole.APPLICATION
    this._canvasContainer.append(widget)
    this._widget = widget
    this._describeCanvas()

    // Two fingers scale the map. One-finger drags stay with the camera
    // pan in `CameraControlSystem`; see `pinch-zoom.ts` for why the two
    // do not fight.
    const pinch = attachPinchZoom(widget, this)
    attachControlTouch(widget, this, pinch)

    // Two fingers undo, three redo — the touch shorthand for the
    // history pill in the corner. Routed as window actions so they go
    // through the same `win.undo` / `win.redo` the buttons and the
    // keyboard use, rather than reaching into the engine from here.
    // In a run two thumbs tapping at once are playing.
    attachMultiFingerTap(widget, (fingers) => {
      if (this._playing) return
      this.activate_action(fingers >= 3 ? 'win.redo' : 'win.undo', null)
    })

    // Press and hold: the engine decides what the hold means from the
    // armed tool and what is under the finger (a tile pick or a
    // placement's context menu) — see `TileEditorSystem.applyLongPress`.
    attachLongPress(widget, (x, y) => {
      if (this._playing) return
      this._excalibur?.longPressAt(x, y)
    })

    keepTypingBeside(widget, (x, y) => !this._playing && this._excalibur?.isOnMap(x, y) === false)

    widget.onReady(async (canvas: HTMLCanvasElement) => {
      // Defer the focus grab out of the engine-init render burst.
      // Grabbing focus synchronously here queues a focus-outline redraw
      // that, under the un-paced render ticks of a freshly-created
      // GLArea (e.g. a headless / D-Bus-driven open where the window
      // isn't getting steady frame callbacks), can crash GTK inside
      // `gtk_css_style_snapshot_outline` — the intermittent engine-init
      // SIGSEGV in TODO.md (confirmed via core-dump backtrace).
      // Idle-scheduling lets the first frames settle before focus moves.
      GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
        // An idle waits for as long as the engine draws, so the editor may be closed by now.
        if (this._widget === widget) widget.grab_focus()
        return GLib.SOURCE_REMOVE
      })
      canvas.width = widget.get_allocated_width() || 800
      canvas.height = widget.get_allocated_height() || 600

      widget.onResize((w: number, h: number) => {
        // Sync the Excalibur viewport with the new GTK allocation
        // IMMEDIATELY — before the next GLArea render. Excalibur's
        // own `FillContainer` ResizeObserver also fires on every
        // notifyElementResize, but it dispatches via a microtask
        // (W3C spec — ResizeObserver batches entries through the
        // "deliver resize loop notifications" cycle). If GTK's next
        // render signal fires before that microtask flushes, the
        // freshly-allocated edge pixels show their initial GL state
        // (pure blue / uninitialized memory) for one frame — visible
        // as a bright flash during fast drags. Pushing the
        // resolution write synchronously here closes the gap: the
        // next render clears the entire new area with Excalibur's
        // backgroundColor (the scratchpad dark from
        // `_applyScratchpadBackground()`), not the GL default.
        if (w === 0 || h === 0) return
        const screen = this._excalibur?.excalibur.screen
        if (!screen) return
        try {
          screen.resolution = { width: w, height: h }
          screen.applyResolutionAndViewport()
        } catch {
          // screen not ready yet — ignore; observer microtask will catch up
        }
      })

      try {
        this._excaliburSubscriptions.push(stampEventTimes(widget, [window, canvas]))
        const engine = new ExcaliburEngine(canvas)
        this._excaliburSubscriptions.push(
          ...forwardEngineEvents(engine, this),
          engine.events.on(EngineEvent.PLACEMENT_GRIP_CHANGED, ({ grip }) =>
            widget.set_cursor_from_name(GRIP_CURSORS[grip]),
          ),
        )
        this._excalibur = engine
        const gl = this._glContext()
        this._rest = gl && widget instanceof WebGLBridge ? restWhenStill(engine, gl, globalThis) : null
        if (this._rest) this._excaliburSubscriptions.push(this._rest)
        engine.setLocalPlayerId(this._localPlayerId)
        engine.setSoundAssetRoot(this._soundAssetRoot)
        engine.setSoundShelf(friendsSounds())
        engine.setPlayerOptions(this._playerOptions)
        if (this._editHistories) engine.setEditHistories(this._editHistories)
        engine.setSaveStore(this._openSaveStore)
        this.setWayOut(this._wayOut)
        this._followAnimationSetting()
        this._pushInsets()
        this._tellHand()
        engine.setCoveredAreas(this._coveredAreas)
        engine.setCanQuit(this._canQuit)
        await engine.initialize()
        // Frame measurement, off unless PIXELRPG_FRAME_PROBE names a file.
        // After `initialize()` so the clock is running and `stats` is populated.
        this._startFrameProbe(GLib.getenv('PIXELRPG_FRAME_PROBE'))
        // Apply the scratchpad backdrop colour as the engine clear
        // colour. With GLArea alpha compositing being unreliable on
        // this stack, painting the backdrop INSIDE the canvas is the
        // robust fallback — the empty area around the map matches the
        // editor scratchpad instead of showing through as opaque white.
        this._applyScratchpadBackground()
        this._ready = true
        // The `ready` signal settles every waiter; drop their rejectors
        // so a later teardown does not walk a list of dead callbacks.
        this._readyRejectors = []
        this.emit('ready')
      } catch (err) {
        const renderer = useFallback ? 'Canvas 2D' : 'WebGL'
        const detail = formatError(err)
        console.error(`[Engine] ${renderer} start failed: ${detail}`)
        this.status = EngineStatus.ERROR
        // `ready` will never be emitted now. Settle the waiters, or every
        // caller sits on a promise with nothing to report.
        this._failStart(`${renderer} start failed: ${detail}`)
        this.emit(EngineEvent.ERROR, detail)
        // Fallback disabled: swapping widgets after a failed GL init causes
        // libepoxy assertions (the dead GLArea context is still queried).
        // Re-enable once Excalibur cleanup is deterministic.
      }
    })
  }

  /** The canvas is what takes keys; the widgets around it only hold it. */
  vfunc_grab_focus(): boolean {
    return this._widget?.grab_focus() ?? false
  }

  // Engine teardown is hooked at TWO points to cover the two paths a
  // widget can leave the tree:
  //
  //   1. App exit — the user closes the window. GTK fires
  //      `close-request` on the GtkWindow BEFORE starting widget
  //      destruction. We catch that and run teardown synchronously,
  //      well before the GC pass that the destruction kicks off.
  //      Without this hook the same teardown would fire from
  //      `vfunc_unroot` mid-GC, which prints
  //      `Attempting to run a JS callback during garbage collection`
  //      (GJS blocks the callback so it's harmless but noisy).
  //
  //   2. Reparent / view swap (no app exit) — the widget is removed
  //      from its parent while the window stays alive. No
  //      `close-request` fires; `vfunc_unroot` is the only signal.
  //      We run teardown there as the fallback.
  //
  // Both call the same `_teardown()` method, which is idempotent
  // (`_teardownComplete` guard), so the app-exit path runs
  // teardown once via `close-request` and then no-ops in
  // `vfunc_unroot`.
  //
  // We deliberately do NOT use `vfunc_unmap` because Adw.Breakpoint
  // reflow unmaps the engine widget when the OverlaySplitView
  // collapses past the tablet breakpoint — `unmap`-fired teardown
  // would stop the Excalibur game loop on every shrink and the
  // canvas would go blank for the rest of the session
  // (Excalibur.stop() → cancelAnimationFrame → frame callback
  // cleared → never recovers). We also avoid `vfunc_dispose`
  // because that always runs mid-GC.
  vfunc_root(): void {
    super.vfunc_root()
    // A re-root (view swap inside the same window) runs this again —
    // release the previous attachment first, or the old toplevel keeps
    // a handler nothing can reach any more.
    this._releaseWindow()
    this._watchTouch()
    const root = this.get_root() as Gtk.Window | null
    if (!root || typeof (root as unknown as { connect?: unknown }).connect !== 'function') return
    this._inputWatcher = watchInput(root, () => this._rest?.wake())
    this._closeRequestRoot = root
    this._closeRequestHandlerId = root.connect('close-request', () => {
      this._teardown()
      return false
    })
  }

  /**
   * Tell the engine what is in the hand anywhere in the window: whoever starts a
   * run by tapping Play needs its controls from the first frame, and the canvas
   * alone would only learn of it at the next tap.
   */
  private _watchTouch(): void {
    this._releaseTouchWatcher()
    const root = this.get_root() as unknown as Gtk.Widget | null
    if (!root) return
    this._hasTouchscreen = hasTouchscreen(root)
    // The press that opened this map, or began the game on another page, was before this widget.
    this._playsByFinger = lastPressWasFinger() ?? this._playsByFinger
    this._touchWatcher = watchHand(root, (finger) => {
      this._playsByFinger = finger
      this._tellHand()
    })
    this._tellHand()
  }

  private _tellHand(): void {
    if (this._hasTouchscreen) this._excalibur?.noteTouchscreen()
    if (this._playsByFinger) this._excalibur?.noteTouch()
    else if (this._playsByFinger === false) this._excalibur?.noteClick()
  }

  private _releaseTouchWatcher(): void {
    this._touchWatcher?.get_widget()?.remove_controller(this._touchWatcher)
    this._touchWatcher = null
  }

  /** Let go of the window: its `close-request` and its input. */
  private _releaseWindow(): void {
    this._inputWatcher?.get_widget()?.remove_controller(this._inputWatcher)
    this._inputWatcher = null
    if (this._closeRequestHandlerId === 0) return
    try {
      this._closeRequestRoot?.disconnect(this._closeRequestHandlerId)
    } catch {
      // root may already be disposed
    }
    this._closeRequestHandlerId = 0
    this._closeRequestRoot = null
  }

  /**
   * Public teardown entry point for callers that destroy the widget
   * outside of the window-close path (e.g. `EngineController.dispose()`
   * when leaving the scene editor view). Idempotent — calling it
   * twice is a no-op. Must run BEFORE the widget is removed from its
   * parent, otherwise the C-side `unroot` happens first and we lose
   * the chance to stop Excalibur cleanly in a non-GC context.
   *
   * We deliberately do NOT override `vfunc_unroot` for this — GJS
   * blocks any JS-side vfunc invocation that fires during GC (the
   * widget destruction pass that follows `gtk_window_destroy()`
   * synchronously triggers GC pressure), so an override there would
   * print `Attempting to run a JS callback during garbage collection`
   * even if its body just delegated back to `super`. The C-side
   * default `unroot` handles the GTK-internal bookkeeping; we just
   * need to make sure our teardown happened first.
   */
  dispose(): void {
    this._teardown()
  }

  private _teardown(): void {
    if (this._teardownComplete) return
    this._teardownComplete = true

    this._releaseWindow()
    this._releaseTouchWatcher()
    this._failStart('engine widget was disposed')

    for (const subscription of this._excaliburSubscriptions) {
      try {
        subscription.close()
      } catch {
        // ignore — listener map may already be gone
      }
    }
    this._excaliburSubscriptions = []

    if (this._styleManagerHandlerId) {
      try {
        Adw.StyleManager.get_default().disconnect(this._styleManagerHandlerId)
      } catch {
        // already disposed
      }
      this._styleManagerHandlerId = 0
    }
    if (this._animationsHandlerId) {
      Gtk.Settings.get_default()?.disconnect(this._animationsHandlerId)
      this._animationsHandlerId = 0
    }

    this._disposeExcalibur()
    this._excalibur = null
    this._releaseCanvas()
  }

  /** End the Excalibur engine. Without a realized canvas its GL calls would crash, so then it only stops. */
  private _disposeExcalibur(): void {
    const engine = this._excalibur
    if (!engine) return
    try {
      if (this._widget?.get_realized()) {
        engine.dispose()
      } else {
        void engine.stop()
        engine.events.clear()
      }
    } catch (error) {
      console.error(`[Engine] teardown failed: ${formatError(error)}`)
    }
  }

  /** The canvas, its gestures and all it draws with go; the map of a closed editor stayed in memory with it. */
  private _releaseCanvas(): void {
    const widget = this._widget
    if (!widget) return
    this._widget = null
    this._canvasContainer.remove(widget)
    releaseGestures(widget)
  }

  /**
   * Record that the engine can never become ready, release the `ready`
   * handlers, and reject everyone waiting on them.
   *
   * Waiters used to be left pending on purpose — every caller
   * dereferences `this._excalibur!` straight after awaiting, so
   * resolving would swap a stall for a `TypeError`. Rejecting gives
   * callers the third option they actually need: `EngineController` can
   * rebuild the widget and `SceneNavigator` can tell the user the map
   * did not open, instead of both sitting on a promise that never
   * settles.
   */
  private _failStart(reason: string): void {
    this._startFailure ??= reason
    this._readyWaiters.disconnectAll()
    const rejectors = [...this._readyRejectors, ...this._inflightRejectors]
    this._readyRejectors = []
    this._inflightRejectors = []
    for (const reject of rejectors) reject(new EngineUnavailableError(reason))
  }

  /**
   * Resolve with `operation`, or reject as soon as the engine can no
   * longer finish it (teardown, failed start) — whichever happens first.
   *
   * See {@link _inflightRejectors} for the stall this closes.
   */
  private _untilTeardown<T>(operation: Promise<T>): Promise<T> {
    if (this._startFailure) {
      return Promise.reject(new EngineUnavailableError(this._startFailure))
    }
    let rejector!: (reason: Error) => void
    const abandoned = new Promise<never>((_resolve, reject) => {
      rejector = reject
    })
    this._inflightRejectors.push(rejector)
    const release = () => {
      const index = this._inflightRejectors.indexOf(rejector)
      if (index >= 0) this._inflightRejectors.splice(index, 1)
    }
    // `Promise.race` subscribes to both sides, so a rejection that
    // arrives after the race settled is already handled — no stray
    // unhandled-rejection warning when `release` loses the entry.
    return Promise.race([operation, abandoned]).finally(release)
  }

  /** `true` once this widget is disposed or its engine failed to start. */
  public get unusable(): boolean {
    return this._teardownComplete || this._startFailure !== null
  }

  /**
   * Resolve once the engine has emitted `ready`; reject if it never can
   * (teardown or a failed start), and reject after
   * {@link READY_TIMEOUT_MS} if the canvas simply never realises — a
   * `Gtk.GLArea` parented into a page that is never mapped emits no
   * `onReady` and no error, which used to leave every caller pending for
   * the rest of the session. A timeout does NOT mark the widget dead:
   * the engine may still be coming up, so the next call waits again.
   */
  private async _waitForReady(): Promise<void> {
    if (this._ready) return
    if (this._startFailure) throw new EngineUnavailableError(this._startFailure)
    await new Promise<void>((resolve, reject) => {
      let timeoutId = 0
      const settle = (finish: () => void) => {
        if (timeoutId) {
          GLib.source_remove(timeoutId)
          timeoutId = 0
        }
        const index = this._readyRejectors.indexOf(rejector)
        if (index >= 0) this._readyRejectors.splice(index, 1)
        finish()
      }
      const rejector = (reason: Error) => settle(() => reject(reason))
      this._readyRejectors.push(rejector)
      this._readyWaiters.connectUntil(this, 'ready', () => {
        settle(resolve)
        return true
      })
      timeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, READY_TIMEOUT_MS, () => {
        timeoutId = 0
        settle(() => reject(new EngineUnavailableError(`canvas not ready after ${READY_TIMEOUT_MS} ms`)))
        return GLib.SOURCE_REMOVE
      })
    })
  }
}
