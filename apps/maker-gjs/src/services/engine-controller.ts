import {
  type ActiveZone,
  type EditHistories,
  EngineEvent,
  type EngineEventMap,
  type GameProjectData,
  type MapData,
  type WayTap,
} from '@pixelrpg/engine'
import type { Engine } from '@pixelrpg/gjs'
import type { ProjectStore } from './project-store.ts'
import { SerialQueue } from './serial-queue.ts'
import { TypedEmitter } from './typed-emitter.ts'
import { ZoomReport } from './zoom-math.ts'

type TilePickedPayload = EngineEventMap[EngineEvent.TILE_PICKED]
type PieceTakenPayload = EngineEventMap[EngineEvent.PIECE_TAKEN]
type PieceSheetsWantedPayload = EngineEventMap[EngineEvent.PIECE_SHEETS_WANTED]
type PieceLaidPayload = EngineEventMap[EngineEvent.PIECE_LAID]
type MapEdgeDraggedPayload = EngineEventMap[EngineEvent.MAP_EDGE_DRAGGED]
type ThingNotErasedPayload = EngineEventMap[EngineEvent.THING_NOT_ERASED]
type PlacementSelectedPayload = EngineEventMap[EngineEvent.PLACEMENT_SELECTED]
type PlacementContextPayload = EngineEventMap[EngineEvent.PLACEMENT_CONTEXT_REQUESTED]
type GroundContextPayload = EngineEventMap[EngineEvent.GROUND_CONTEXT_REQUESTED]
type ArrivalPickPayload = EngineEventMap[EngineEvent.ARRIVAL_PICK_REQUESTED]
type LayerFlagChangedPayload = EngineEventMap[EngineEvent.LAYER_FLAG_CHANGED]
type LayerListChangedPayload = EngineEventMap[EngineEvent.LAYER_LIST_CHANGED]
type EquipmentChangedPayload = EngineEventMap[EngineEvent.EQUIPMENT_CHANGED]
type FlagSetPayload = EngineEventMap[EngineEvent.FLAG_SET]
type InventoryChangedPayload = EngineEventMap[EngineEvent.INVENTORY_CHANGED]
type GoldChangedPayload = EngineEventMap[EngineEvent.GOLD_CHANGED]
type CommandExecutedPayload = EngineEventMap[EngineEvent.COMMAND_EXECUTED]
type MapLoadedPayload = EngineEventMap[EngineEvent.MAP_LOADED]

/**
 * Slot the engine widget gets attached to once it's been (re)created.
 * In the maker that's the `SceneEditorView.setEngineWidget` call —
 * keeping the integration point as a callback lets this controller
 * stay UI-agnostic and unit-testable later.
 *
 * Called once per widget: a canvas that leaves its parent loses its GL
 * context and never draws again.
 */
export type EngineSlot = (engine: Engine | null) => void

/** `coming`: an engine is being started and shows no map to edit yet. */
export type EnginePhase = 'none' | 'coming' | 'up'

/** Whatever of the project an open map shows or answers with. */
const PROJECT_EVENTS = [
  'entity-library-changed',
  'game-systems-changed',
  'flags-changed',
  'items-changed',
  'routines-changed',
  'tasks-changed',
  'languages-changed',
  'ui-changed',
  'sounds-changed',
] as const

/** Typed event map for {@link EngineController.on}. */
export interface EngineControllerEvents {
  /**
   * An engine is being started, shows a map, or is about to be torn down. The
   * last one comes while it still works.
   */
  'phase-changed': EnginePhase
  /**
   * Camera zoom changed (scroll-wheel, Ctrl+= etc.). Filtered through a
   * 0.01-zoom dead-band so tiny floating-point drift doesn't spam the
   * OSD label.
   */
  'zoom-changed': number
  /**
   * The active scene's undo-stack mutated (paint / erase / undo /
   * redo). Fired once with the current snapshot when an engine + map
   * load, then on every stack change — and with `{ false, false }` on
   * {@link EngineController.dispose} so `win.undo` / `win.redo` grey
   * out without an engine.
   */
  'undo-changed': { canUndo: boolean; canRedo: boolean }
  /**
   * The engine's `TILE_PICKED` event (eyedropper click). The host
   * routes the picked tile through its tile-palette state (palette
   * highlight + context chip + engine `ActiveTileComponent` stay in
   * sync) and flips the tool back to `pencil` for a Tiled-style
   * "pick then immediately paint" workflow.
   */
  'tile-picked': TilePickedPayload
  /** A frame was drawn on the map; its piece is the brush now, unless nothing was in it. */
  'piece-taken': PieceTakenPayload
  /** A piece is being laid on a map without its sheets. Whoever has them gives them before returning. */
  'piece-sheets-wanted': PieceSheetsWantedPayload
  /** A piece was laid; says what of it could not go where it was taken from. */
  'piece-laid': PieceLaidPayload
  'layer-wanted': EngineEventMap[EngineEvent.LAYER_WANTED]
  'map-edge-dragged': MapEdgeDraggedPayload
  'thing-not-erased': ThingNotErasedPayload
  /** While somebody builds in a run: the hero of a friend was tapped, or the camera goes along with one. */
  'friends-hero-tapped': EngineEventMap[EngineEvent.FRIENDS_HERO_TAPPED]
  'hero-followed': EngineEventMap[EngineEvent.HERO_FOLLOWED]
  /**
   * The engine's `PLACEMENT_SELECTED` event (`'select'`-tool click).
   * The host mirrors the pick into the Selected page; the engine-side
   * selection state is already mutated inside the system, so the canvas
   * ring updates without the host.
   */
  'placement-selected': PlacementSelectedPayload
  /** The local selection set, however it changed: a tap, or the selected thing being removed. */
  'selection-changed': readonly string[]
  /**
   * The engine's `PLACEMENT_CONTEXT_REQUESTED` event — a long press or
   * a right click landed on a placement. It arrives right after the matching
   * `placement-selected`, so the host only has to open the context
   * menu at `screenPos`; the selection is already current.
   */
  'placement-context': PlacementContextPayload
  /** The same on the ground, where no thing is in the way: the topmost picture there is asked about. */
  'ground-context': GroundContextPayload
  /**
   * The engine's `PLACEMENT_MOVE_REQUESTED` event — a tap landed while
   * a placement was armed for a one-shot move. The system deliberately
   * does NOT move it (the guard chain lives in `EditOperations`), so
   * this controller answers with `Engine.movePlacement` and reports
   * whether it went through; the host then refreshes and persists.
   */
  'placement-moved': { placementId: string; moved: boolean }
  /**
   * A tap while a round is drawn, answered with `Engine.tapRoundStop` for
   * the same reason. `done` says whether the stop was set or taken away.
   */
  'round-stop-tapped': { placementId: string; done: boolean }
  /** The way that is being drawn was asked to go on; `did` is what came of it. */
  'way-tapped': { askId: string; did: WayTap }
  /**
   * The engine's `ARRIVAL_PICK_REQUESTED` event — a tap landed on a map
   * that was in § 6.2's pick mode, naming the tile a door on ANOTHER
   * map arrives at. Unlike the move above, nothing is performed here:
   * the answer is an edit on each of two maps with a navigation between
   * them, and only the window can do that (`ArrivalFlow`).
   */
  'arrival-picked': ArrivalPickPayload
  /** A tap on a tile with any tool, after the tool has done what it does. */
  'tile-clicked': EngineEventMap[EngineEvent.TILE_CLICKED]
  /**
   * The engine's `LAYER_FLAG_CHANGED` event — fired on every
   * application path of the layer-flag commands (local toggle,
   * undo/redo, AND inbound peer ops, which don't emit
   * `COMMAND_EXECUTED`) so the Layers page follows changes the
   * inspector didn't originate, just like the canvas does.
   */
  'layer-flag-changed': LayerFlagChangedPayload
  /**
   * The engine's `LAYER_LIST_CHANGED` event — a layer was added, moved
   * or changed plane on any application path (local, undo/redo, inbound
   * peer op). The host re-reads the map's layer list into the Layers page.
   */
  'layer-list-changed': LayerListChangedPayload
  /**
   * What the tools draw changed: zones, or (`null`) tiles and things. Pick, a
   * deleted zone, an armed tile and a map switch come this way too.
   */
  'active-zone-changed': ActiveZone | null
  /** A thing was placed, changed or removed on the map, on any path. */
  'placements-changed': EngineEventMap[EngineEvent.PLACEMENTS_CHANGED]
  /** An undo that was over turned out to have left a friend's work as it is. */
  'friends-work-kept': EngineEventMap[EngineEvent.FRIENDS_WORK_KEPT]
  /** The story of a test run came to its end. */
  'ending-reached': EngineEventMap[EngineEvent.ENDING_REACHED]
  /**
   * A command changed the map: a stroke, a placed thing, a layer — done,
   * undone or redone here, or applied for a peer. Fired after the change
   * is in, so the host can save it. Nothing a test run does gets here.
   */
  'map-edited': { mapId: string }
  /**
   * A command was done here: by the person, or by the actor `origin` names.
   * A redo comes this way too, with the very command it does again. Never a
   * peer's edit, never an undo.
   */
  'command-executed': CommandExecutedPayload & { mapId: string }
  /**
   * Fired once per pointer tile-transition over the active map — drives
   * the floating-zoom OSD's coord readout (the `12, 7` label).
   */
  'pointer-tile-changed': { sceneId: string; tileX: number; tileY: number }
  /**
   * The engine swapped to a different map. The host opens maps itself,
   * so the only sender this actually matters for is a teleport taken
   * mid-run: the engine walks the hero through a door and loads the
   * destination without the window asking, leaving the scene pill, the
   * header title and the inspector describing the room the player just
   * left. The host follows the engine's map rather than the other way
   * round — see `SceneNavigator.followEngineMap`.
   */
  'map-loaded': MapLoadedPayload
  /** The local player set off a thing of the map in a run. */
  'thing-triggered': { placementId: string }
  'item-missing': EngineEventMap[EngineEvent.ITEM_MISSING]
  'edit-waits': EngineEventMap[EngineEvent.EDIT_WAITS]
  'waits-for-next-run': EngineEventMap[EngineEvent.WAITS_FOR_NEXT_RUN]
  'house-copied': EngineEventMap[EngineEvent.HOUSE_COPIED]
  'house-deleted': EngineEventMap[EngineEvent.HOUSE_DELETED]
  'house-marked': EngineEventMap[EngineEvent.HOUSE_MARKED]
  'house-moved': EngineEventMap[EngineEvent.HOUSE_MOVED]
  'house-room-wanted': EngineEventMap[EngineEvent.HOUSE_ROOM_WANTED]
  'needed-things-wanted': EngineEventMap[EngineEvent.NEEDED_THINGS_WANTED]
  'house-stays': EngineEventMap[EngineEvent.HOUSE_STAYS]
  'sheet-buildings-wanted': EngineEventMap[EngineEvent.SHEET_BUILDINGS_WANTED]
  'target-missing': EngineEventMap[EngineEvent.TARGET_MISSING]
  'words-missing': EngineEventMap[EngineEvent.WORDS_MISSING]
  'way-blocked': EngineEventMap[EngineEvent.WAY_BLOCKED]
  /** What a player holds or wears changed; `auto` = a pickup equipped itself. */
  'equipment-changed': EquipmentChangedPayload
  'flag-set': FlagSetPayload
  /** A bag quantity or a purse moved. */
  'inventory-changed': InventoryChangedPayload
  'gold-changed': GoldChangedPayload
  /** The player talked to somebody, or somebody comes along or goes home. */
  'people-changed': undefined
  /** The in-game text box closed (the last page was dismissed). */
  'dialogue-closed': undefined
  /** The player confirmed "Quit" in the pause menu; the run is still there. */
  'quit-requested': undefined
  /** The slots of the run were read again. */
  'save-slots-read': undefined
  /**
   * The person touched the canvas themselves — a tap or the start of a
   * drag, nothing about what it did. The host uses it to drop
   * camera-follow: taking the wheel back is how you stop following
   * someone, the same way a scroll stops a "jump to bottom" in a chat.
   *
   * Deliberately NOT `COMMAND_EXECUTED`: the in-process AI assistant
   * executes through this very engine, so a command-based cancel would
   * stop following the AI on the AI's own first edit. The engine's
   * `PointerGestureSystem` emits these two only from real pointer input.
   *
   * `undefined` rather than `void`: the emitter passes a payload
   * positionally, and the fact that this event carries none is a value,
   * not a return type.
   */
  'pointer-input': undefined
}

/**
 * Every engine → UI bridge {@link EngineController} opens, named. One
 * name per hook, attached once per engine instance and forgotten
 * wholesale on {@link EngineController.dispose} — see
 * {@link EngineController._attachedHooks} for why they are a set and
 * not a field each.
 */
export const ENGINE_HOOKS = [
  'zoom',
  'undo',
  'tile-picked',
  'pieces',
  'houses',
  'friends-heroes',
  'placement-selected',
  'selection',
  'placement-context',
  'ground-context',
  'placement-move',
  'round-stops',
  'way-tiles',
  'arrival-pick',
  'tile-clicked',
  'layer-flag',
  'layer-list',
  'active-zone',
  'placements',
  'map-edits',
  'pointer-tile',
  'map-loaded',
  'runtime-effects',
  'pointer-input',
] as const

/** One of {@link ENGINE_HOOKS}. */
export type EngineHook = (typeof ENGINE_HOOKS)[number]

/**
 * Encapsulates the engine widget's lifecycle for the maker:
 *
 * - Creates a fresh `Engine` on demand, initialises it, hands it to the
 *   host slot, loads project + map, and applies the default editor
 *   state.
 * - Caches the currently-loaded project / map so subsequent
 *   `ensureForMap` calls skip re-loading the same data.
 * - Wires the engine hooks exactly once per engine instance and
 *   re-emits them as typed controller events (see
 *   {@link EngineControllerEvents}) — subscribe via {@link on}.
 * - Disposes cleanly when the host navigates away from the scene
 *   editor (`vfunc_unmap` on the gjs `Engine` widget nulls out the
 *   underlying Excalibur instance, so caching the wrapper across view
 *   switches yields a TypeError on the next call).
 *
 * The host should call {@link dispose} from `_setView` when leaving
 * the scene editor and {@link ensureForMap} from `_hydrateSceneEditor`
 * when entering it.
 */
export class EngineController {
  private _engine: Engine | null = null
  private _projectPath: string | null = null
  private _phase: EnginePhase = 'none'
  /** Whether the engine only comes up for a map one zooms towards, see {@link warmUp}. */
  private _isAhead = false
  private readonly _zoomReport = new ZoomReport()
  /**
   * Which of {@link ENGINE_HOOKS} are live on the CURRENT engine — the
   * only record of that, so {@link dispose} forgets all of them by
   * clearing one set.
   *
   * It used to be one `_xHookAttached` boolean per hook, reset by a
   * hand-written list in `dispose`; that list had already lost
   * `layer-list`, so after one view switch the Layers page stopped
   * following add / reorder / plane changes with nothing reporting it.
   * A set cannot fall out of sync with itself.
   */
  private readonly _attachedHooks = new Set<EngineHook>()
  private readonly _events = new TypedEmitter<EngineControllerEvents>()
  /**
   * Excalibur `events.on(...)` subscriptions opened on the current engine
   * (TILE_PICKED / PLACEMENT_SELECTED / LAYER_FLAG_CHANGED). Closed in
   * {@link dispose} so teardown is deterministic rather than relying on the
   * engine emitter being GC'd — the closures capture `this`, so a pinned
   * emitter would otherwise keep firing into a controller whose `_engine`
   * is a newer instance. (The zoom/undo/pointer hooks are not in here: the
   * gjs `Engine` widget keeps those disposers itself and releases them in
   * its own teardown, which is why those three `on…` methods answer with a
   * plain "did I subscribe?" boolean.)
   */
  private readonly _hookSubs: Array<{ close(): void }> = []
  /** Bring-up runs one at a time — see {@link ensureForMap}. */
  private readonly _queue = new SerialQueue()

  /**
   * @param slot        where the engine widget gets mounted.
   * @param createEngine builds the engine widget. Injected rather than
   *   `new Engine()`-ed inline so this controller stays free of a value
   *   import from `@pixelrpg/gjs` — that keeps it (and its hook wiring)
   *   unit-testable off the GTK stack.
   * @param projectData the open project's data. The engine reads that object
   *   itself, so an edit in the store is an edit in the engine.
   * @param projectMapData the open project's data of one map. The engine
   *   edits that object itself, so the project and the canvas are never
   *   two versions of the same map.
   * @param editHistories what can be undone on each map of the open project.
   *   It lives as long as the project is open, an engine only as long as the
   *   map editor is.
   * @param pictureOf the file with the picture of a sheet, for a friend who
   *   plays along and has not got it.
   */
  constructor(
    private readonly slot: EngineSlot,
    private readonly createEngine: () => Engine,
    private readonly projectData: () => GameProjectData | undefined,
    private readonly projectMapData: (mapId: string) => MapData | undefined,
    private readonly editHistories: () => EditHistories | undefined,
    private readonly pictureOf: (spriteSetId: string) => Uint8Array | null = () => null,
  ) {}

  /** What an open map shows or answers with, and what a run that goes on takes of it. */
  follow(store: Pick<ProjectStore, 'on'>): void {
    for (const event of PROJECT_EVENTS) store.on(event, () => this.engine?.projectChanged())
    for (const event of ['map-music-changed', 'map-mood-changed'] as const)
      store.on(event, ({ mapId }) => this.engine?.mapAirChanged(mapId))
  }

  /** The currently-active engine, or `null` if disposed. One that is only ahead is nobody's yet. */
  get engine(): Engine | null {
    return this._isAhead ? null : this._engine
  }

  /** The engine of {@link warmUp}, until a map is opened with it. */
  get ahead(): Engine | null {
    return this._isAhead ? this._engine : null
  }

  /** Whether an engine is there or coming up for nobody yet. */
  get isWarm(): boolean {
    return this._isAhead
  }

  /**
   * Bring `mapId` up behind the page that is shown, so that it is there when
   * somebody zooms into it. Nobody hears of this engine, and no edit reaches it:
   * whoever changes the project has to {@link letGo} of it. Opening a map takes
   * it over. Answers `null` when that came first, or it did not come up.
   */
  async warmUp(projectPath: string, mapId: string): Promise<Engine | null> {
    if (this.engine) return null
    this._isAhead = true
    try {
      await this._queue.run(async () => {
        if (this._isAhead) await this._bringUp(projectPath, mapId)
      })
    } catch (error) {
      console.warn('[EngineController] No map ahead:', error)
      this.letGo()
    }
    return this.ahead?.currentMapId === mapId ? this.ahead : null
  }

  /** Give the engine of {@link warmUp} up; one with an open map stays. */
  letGo(): void {
    if (this._isAhead) this.dispose()
  }

  get phase(): EnginePhase {
    return this._phase
  }

  private _setPhase(phase: EnginePhase): void {
    if (phase === this._phase) return
    this._phase = phase
    this._events.emit('phase-changed', phase)
  }

  /** Subscribe to a controller event. Returns an unsubscribe closure. */
  on<K extends keyof EngineControllerEvents>(
    event: K,
    listener: (payload: EngineControllerEvents[K]) => void,
  ): () => void {
    return this._events.on(event, listener)
  }

  /**
   * Ensure the engine is alive, attached to the host slot, and has the
   * requested project + map loaded. Recreates the engine if the
   * cached wrapper has lost its Excalibur instance.
   *
   * Calls are SERIALISED — a second one queues behind the first instead
   * of interleaving with it. Every caller arrives through
   * `SceneNavigator.open`, which starts hydration with `void
   * this._hydrate(…)`, so two map opens in quick succession (an atlas
   * double-click, two `win.open-scene-by-id` in a row) used to run
   * concurrently over `_engine` and `_projectPath`. Both then
   * read `_projectPath === null`, both called `loadProject`, and two
   * `excalibur.start()` calls on one Excalibur engine deadlock: neither
   * loader ever reaches `afterload`, so no map is ever loaded and BOTH
   * hydration chains hang forever with no error to report. The editor
   * sits on an empty scene for the rest of the session. Serialising is
   * what makes the cache checks below mean anything.
   */
  ensureForMap(projectPath: string, mapId: string): Promise<void> {
    if (this._isAhead) {
      this._isAhead = false
      if (this._engine) this._setPhase('coming')
    }
    return this._queue.run(() => this._bringUp(projectPath, mapId))
  }

  private async _bringUp(projectPath: string, mapId: string): Promise<void> {
    // `unusable`, not `!excalibur`: the widget assigns its Excalibur
    // instance only once the GLArea has realised, so `!excalibur` is
    // also true for an engine that is merely still starting. Tearing
    // THAT down is how a second bring-up used to kill a healthy
    // in-flight one. `unusable` means disposed or failed — the two
    // states a rebuild is the right answer to.
    if (this._engine?.unusable) {
      this.dispose()
    }

    try {
      // Held locally as well as on the instance: `dispose()` may land on
      // any `await` below and nulls the field, and the operations have to
      // keep talking to the widget that is rejecting them rather than
      // read a field TypeScript can no longer narrow.
      let engine = this._engine
      if (!engine) {
        engine = this.createEngine()
        this._engine = engine
        if (!this._isAhead) this._setPhase('coming')
        this.slot(engine)
        await engine.initialize()
      }

      if (this._projectPath !== projectPath) {
        const histories = this.editHistories()
        if (histories) engine.setEditHistories(histories)
        await engine.loadProject(projectPath, {
          projectData: this.projectData(),
          mapData: this.projectMapData,
          pictureOf: this.pictureOf,
          initialMapId: mapId,
          startMapMayFail: true,
        })
        this._projectPath = projectPath
      }
      // Ask the engine which map is up, never remember it here: loading the
      // project may have failed to open it, and a door in a run opens another one.
      if (engine.currentMapId !== mapId) await this._changeMap(engine, mapId)
    } catch (error) {
      // `dispose()` landed mid-bring-up — the user left the map editor
      // before its project finished loading, so the widget rejected the
      // in-flight load to let this queue slot drain (see
      // `Engine._inflightRejectors`). That is navigation, not a failure:
      // reporting it would toast "Failed to load map" over the page the
      // user just went back to.
      if (this._engine) throw error
    } finally {
      // Hook attachment does NOT ride on the load succeeding: a failed one
      // leaves a live engine behind until the host lets go of it, and one
      // without its bridges looks completely normal.
      if (!this._isAhead) {
        this._attachHooks()
        // After the hooks: what waited for this engine goes in now, and is to be heard.
        if (this._engine) this._setPhase(this._engine.excalibur ? 'up' : 'none')
      }
    }

    // Active tool / tile / layer are pushed by the host
    // (`ApplicationWindow._hydrateSceneEditor`) so the UI's GAction
    // stays the source of truth across map switches. The controller
    // intentionally doesn't reset them here; doing so would force the
    // tool back to a hardcoded default and desync from the toolbar.
  }

  /** Until the new map is up the canvas shows the one before it, which nobody means to paint on any more. */
  private async _changeMap(engine: Engine, mapId: string): Promise<void> {
    engine.canTarget = false
    try {
      await engine.loadMap(mapId)
    } finally {
      engine.canTarget = true
    }
  }

  /**
   * Open every engine → UI bridge that is not open yet. Idempotent per
   * engine instance, so callers may run it after any step that could
   * have created the engine.
   */
  private _attachHooks(): void {
    this._attachZoomHook()
    this._attachUndoHook()
    this._attachTilePickedHook()
    this._attachPiecesHook()
    this._attachHousesHook()
    this._attachFriendsHeroesHook()
    this._attachPlacementSelectedHook()
    this._attachSelectionHook()
    this._attachPlacementContextHook()
    this._attachGroundContextHook()
    this._attachPlacementMoveHook()
    this._attachRoundStopHook()
    this._attachArrivalPickHook()
    this._attachWayHook()
    this._attachTileClickedHook()
    this._attachLayerFlagHook()
    this._attachLayerListHook()
    this._attachActiveZoneHook()
    this._attachPlacementsHook()
    this._attachMapEditsHook()
    this._attachPointerTileHook()
    this._attachMapLoadedHook()
    this._attachRuntimeEffectHooks()
    this._attachPointerInputHook()
  }

  /**
   * Run `attach` once per engine instance and remember it by name.
   * `attach` reports whether it managed to subscribe — the gjs `Engine`
   * widget refuses while its Excalibur instance is not up yet — and only
   * a `true` is recorded, so a later call retries.
   */
  private _attachOnce(hook: EngineHook, attach: (engine: Engine) => boolean): void {
    if (this._attachedHooks.has(hook) || !this._engine) return
    if (attach(this._engine)) this._attachedHooks.add(hook)
  }

  /** Tear the engine down. Idempotent. */
  dispose(): void {
    this._isAhead = false
    if (!this._engine) return
    this._setPhase('none')
    // Tear the Excalibur engine + bridge subscriptions down BEFORE
    // detaching the widget from its parent. The widget's own
    // `vfunc_unroot` can't be overridden to do this work because
    // GTK widget destruction kicks off a GC pass and GJS blocks
    // any JS-side vfunc call that fires during GC (the
    // `Attempting to run a JS callback during garbage collection`
    // critical). Calling `Engine.dispose()` synchronously here keeps
    // teardown in a user-action context where JS callbacks run
    // freely.
    // Close the excalibur subscriptions we own before tearing the engine
    // down, so the capturing closures stop firing deterministically.
    for (const sub of this._hookSubs) sub.close()
    this._hookSubs.length = 0
    this._engine.dispose()
    this.slot(null)
    this._engine = null
    this._projectPath = null
    this._attachedHooks.clear()
    // Drop the cached undo state on the host side too — without an
    // engine, both actions should be disabled regardless of what the
    // last loaded scene reported.
    this._events.emit('undo-changed', { canUndo: false, canRedo: false })
  }

  /** Read the current camera zoom (1 = 100%) or `null` if no engine. */
  getCameraZoom(): number | null {
    return this.engine?.getCameraZoom() ?? null
  }

  /** Apply an absolute zoom value to the camera. Returns `false` (untouched) if no engine. */
  applyZoom(zoom: number): boolean {
    if (this.engine?.getCameraZoom() == null) return false
    this.engine.setCameraZoom(zoom)
    return true
  }

  /** So many steps nearer, or farther below 0, as World has them. `held` is a key that repeats itself. */
  stepZoom(steps: number, held: boolean): void {
    this.engine?.stepZoom(steps, held)
  }

  private _attachZoomHook(): void {
    this._attachOnce('zoom', (engine) =>
      engine.onCameraZoomChanged((zoom, cut) => {
        if (this._zoomReport.isNews(zoom, cut)) this._events.emit('zoom-changed', zoom)
      }),
    )
  }

  private _attachUndoHook(): void {
    this._attachOnce('undo', (engine) =>
      engine.onUndoStackChanged((state) => {
        this._events.emit('undo-changed', state)
      }),
    )
  }

  private _attachTilePickedHook(): void {
    this._attachOnce('tile-picked', (engine) => {
      this._hookSubs.push(
        engine.events.on(EngineEvent.TILE_PICKED, (payload) => {
          this._events.emit('tile-picked', payload)
        }),
      )
      return true
    })
  }

  private _attachPiecesHook(): void {
    this._attachOnce('pieces', (engine) => {
      this._hookSubs.push(
        engine.events.on(EngineEvent.PIECE_TAKEN, (payload) => this._events.emit('piece-taken', payload)),
        engine.events.on(EngineEvent.PIECE_SHEETS_WANTED, (payload) =>
          this._events.emit('piece-sheets-wanted', payload),
        ),
        engine.events.on(EngineEvent.PIECE_LAID, (payload) => this._events.emit('piece-laid', payload)),
        engine.events.on(EngineEvent.LAYER_WANTED, (payload) => this._events.emit('layer-wanted', payload)),
        engine.events.on(EngineEvent.MAP_EDGE_DRAGGED, (payload) => this._events.emit('map-edge-dragged', payload)),
        engine.events.on(EngineEvent.THING_NOT_ERASED, (payload) => this._events.emit('thing-not-erased', payload)),
      )
      return true
    })
  }

  private _attachHousesHook(): void {
    this._attachOnce('houses', ({ events }) => {
      this._hookSubs.push(
        events.on(EngineEvent.HOUSE_COPIED, (payload) => this._events.emit('house-copied', payload)),
        events.on(EngineEvent.HOUSE_DELETED, (payload) => this._events.emit('house-deleted', payload)),
        events.on(EngineEvent.HOUSE_MARKED, (payload) => this._events.emit('house-marked', payload)),
        events.on(EngineEvent.HOUSE_MOVED, (payload) => this._events.emit('house-moved', payload)),
        events.on(EngineEvent.HOUSE_ROOM_WANTED, (payload) => this._events.emit('house-room-wanted', payload)),
        events.on(EngineEvent.NEEDED_THINGS_WANTED, (payload) => this._events.emit('needed-things-wanted', payload)),
        events.on(EngineEvent.HOUSE_STAYS, (payload) => this._events.emit('house-stays', payload)),
        events.on(EngineEvent.SHEET_BUILDINGS_WANTED, (payload) =>
          this._events.emit('sheet-buildings-wanted', payload),
        ),
      )
      return true
    })
  }

  private _attachFriendsHeroesHook(): void {
    this._attachOnce('friends-heroes', (engine) => {
      this._hookSubs.push(
        engine.events.on(EngineEvent.FRIENDS_HERO_TAPPED, (friend) => this._events.emit('friends-hero-tapped', friend)),
        engine.events.on(EngineEvent.HERO_FOLLOWED, (now) => this._events.emit('hero-followed', now)),
      )
      return true
    })
  }

  private _attachPlacementSelectedHook(): void {
    this._attachOnce('placement-selected', (engine) => {
      this._hookSubs.push(
        engine.events.on(EngineEvent.PLACEMENT_SELECTED, (payload) => {
          this._events.emit('placement-selected', payload)
        }),
      )
      return true
    })
  }

  private _attachSelectionHook(): void {
    this._attachOnce('selection', (engine) =>
      engine.onSelectionChanged((placementIds) => this._events.emit('selection-changed', placementIds)),
    )
  }

  private _attachPlacementContextHook(): void {
    this._attachOnce('placement-context', (engine) => {
      this._hookSubs.push(
        engine.events.on(EngineEvent.PLACEMENT_CONTEXT_REQUESTED, (payload) => {
          this._events.emit('placement-context', payload)
        }),
      )
      return true
    })
  }

  private _attachGroundContextHook(): void {
    this._attachOnce('ground-context', (engine) => {
      this._hookSubs.push(
        engine.events.on(EngineEvent.GROUND_CONTEXT_REQUESTED, (payload) => {
          this._events.emit('ground-context', payload)
        }),
      )
      return true
    })
  }

  /**
   * Answer the engine's move request. Performing the move here rather
   * than in the host keeps the whole one-shot in one place: arm (an
   * action), consume (the system), perform (here). The host only hears
   * the outcome.
   */
  private _attachPlacementMoveHook(): void {
    this._attachOnce('placement-move', (engine) => {
      this._hookSubs.push(
        engine.events.on(EngineEvent.PLACEMENT_MOVE_REQUESTED, ({ placementId, coords }) => {
          const moved = engine.excalibur?.movePlacement(placementId, coords.x, coords.y) ?? false
          this._events.emit('placement-moved', { placementId, moved })
        }),
      )
      return true
    })
  }

  private _attachRoundStopHook(): void {
    this._attachOnce('round-stops', (engine) => {
      this._hookSubs.push(
        engine.events.on(EngineEvent.ROUND_STOP_REQUESTED, ({ placementId, coords }) => {
          const done = engine.excalibur?.tapRoundStop(placementId, coords.x, coords.y) ?? false
          this._events.emit('round-stop-tapped', { placementId, done })
        }),
      )
      return true
    })
  }

  private _attachWayHook(): void {
    this._attachOnce('way-tiles', (engine) => {
      this._hookSubs.push(
        engine.events.on(EngineEvent.WAY_TILE_REQUESTED, ({ askId, coords }) => {
          const did = engine.excalibur?.tapWay(coords.x, coords.y)
          if (did) this._events.emit('way-tapped', { askId, did })
        }),
      )
      return true
    })
  }

  /**
   * Hand the arrival pick straight to the host. There is nothing to
   * perform here — see {@link EngineControllerEvents}' `arrival-picked`.
   */
  private _attachArrivalPickHook(): void {
    this._attachOnce('arrival-pick', (engine) => {
      this._hookSubs.push(
        engine.events.on(EngineEvent.ARRIVAL_PICK_REQUESTED, (payload) => {
          this._events.emit('arrival-picked', payload)
        }),
      )
      return true
    })
  }

  private _attachTileClickedHook(): void {
    this._attachOnce('tile-clicked', (engine) => {
      this._hookSubs.push(
        engine.events.on(EngineEvent.TILE_CLICKED, (payload) => {
          this._events.emit('tile-clicked', payload)
        }),
      )
      return true
    })
  }

  private _attachLayerFlagHook(): void {
    this._attachOnce('layer-flag', (engine) => {
      this._hookSubs.push(
        engine.events.on(EngineEvent.LAYER_FLAG_CHANGED, (payload) => {
          this._events.emit('layer-flag-changed', payload)
        }),
      )
      return true
    })
  }

  private _attachLayerListHook(): void {
    this._attachOnce('layer-list', (engine) => {
      this._hookSubs.push(
        engine.events.on(EngineEvent.LAYER_LIST_CHANGED, (payload) => {
          this._events.emit('layer-list-changed', payload)
        }),
      )
      return true
    })
  }

  private _attachActiveZoneHook(): void {
    this._attachOnce('active-zone', (engine) =>
      engine.onActiveZoneChanged((zone) => {
        this._events.emit('active-zone-changed', zone)
      }),
    )
  }

  private _attachPlacementsHook(): void {
    this._attachOnce('placements', (engine) => {
      this._hookSubs.push(
        engine.events.on(EngineEvent.PLACEMENTS_CHANGED, (payload) => {
          this._events.emit('placements-changed', payload)
        }),
        engine.events.on(EngineEvent.FRIENDS_WORK_KEPT, (payload) => {
          this._events.emit('friends-work-kept', payload)
        }),
        engine.events.on(EngineEvent.ENDING_REACHED, (payload) => {
          this._events.emit('ending-reached', payload)
        }),
      )
      return true
    })
  }

  private _attachMapEditsHook(): void {
    this._attachOnce('map-edits', (engine) => {
      const report = ({ mapId = engine.currentMapId }: { mapId?: string | null } = {}) => {
        if (mapId) this._events.emit('map-edited', { mapId })
      }
      this._hookSubs.push(
        engine.events.on(EngineEvent.COMMAND_EXECUTED, (payload) => {
          report(payload)
          const mapId = payload.mapId ?? engine.currentMapId
          if (mapId) this._events.emit('command-executed', { ...payload, mapId })
        }),
        engine.events.on(EngineEvent.COMMAND_REVERTED, report),
        engine.events.on(EngineEvent.REMOTE_COMMAND_APPLIED, () => report()),
      )
      return true
    })
  }

  private _attachPointerTileHook(): void {
    this._attachOnce('pointer-tile', (engine) =>
      engine.onPointerTileChanged((payload) => {
        this._events.emit('pointer-tile-changed', payload)
      }),
    )
  }

  private _attachMapLoadedHook(): void {
    this._attachOnce('map-loaded', (engine) => {
      this._hookSubs.push(
        engine.events.on(EngineEvent.MAP_LOADED, (payload) => {
          this._events.emit('map-loaded', payload)
        }),
      )
      return true
    })
  }

  /**
   * Subscribe to what happens in a run (`flag-set`, `item-missing`, the
   * bag, `dialogue-closed` and the like), re-emitting each as a
   * typed controller event. One method covers all (they share the
   * same lifecycle + teardown); the host decides how to present them.
   */
  private _attachRuntimeEffectHooks(): void {
    this._attachOnce('runtime-effects', (engine) => {
      this._hookSubs.push(
        engine.events.on(EngineEvent.TRIGGER_FIRED, ({ entityId, playerId }) => {
          const placementId = playerId ? null : engine.excalibur?.placementIdOf(entityId)
          if (placementId) this._events.emit('thing-triggered', { placementId })
        }),
        engine.events.on(EngineEvent.ITEM_MISSING, (payload) => this._events.emit('item-missing', payload)),
        engine.events.on(EngineEvent.EDIT_WAITS, (payload) => this._events.emit('edit-waits', payload)),
        engine.events.on(EngineEvent.WAITS_FOR_NEXT_RUN, (payload) => this._events.emit('waits-for-next-run', payload)),
        engine.events.on(EngineEvent.TARGET_MISSING, (payload) => this._events.emit('target-missing', payload)),
        engine.events.on(EngineEvent.WORDS_MISSING, (payload) => this._events.emit('words-missing', payload)),
        engine.events.on(EngineEvent.WAY_BLOCKED, (payload) => this._events.emit('way-blocked', payload)),
        engine.events.on(EngineEvent.EQUIPMENT_CHANGED, (payload) => this._events.emit('equipment-changed', payload)),
        engine.events.on(EngineEvent.FLAG_SET, (payload) => this._events.emit('flag-set', payload)),
        engine.events.on(EngineEvent.INVENTORY_CHANGED, (payload) => this._events.emit('inventory-changed', payload)),
        engine.events.on(EngineEvent.GOLD_CHANGED, (payload) => this._events.emit('gold-changed', payload)),
        ...[
          EngineEvent.TALK_FINISHED,
          EngineEvent.QUESTION_ANSWERED,
          EngineEvent.FRIEND_JOIN_REQUESTED,
          EngineEvent.FRIEND_LEAVE_REQUESTED,
        ].map((event) => engine.events.on(event, () => this._events.emit('people-changed', undefined))),
        engine.events.on(EngineEvent.DIALOGUE_CLOSED, () => this._events.emit('dialogue-closed', undefined)),
        engine.events.on(EngineEvent.QUIT_REQUESTED, () => this._events.emit('quit-requested', undefined)),
        engine.events.on(EngineEvent.SAVE_SLOTS_READ, () => this._events.emit('save-slots-read', undefined)),
      )
      return true
    })
  }

  /**
   * Collapse the engine's two "a human touched the canvas" events into
   * one `pointer-input` — see {@link EngineControllerEvents}. Both, not
   * one: a tap paints, a drag pans, and either is the person taking the
   * camera back from whoever it was following.
   */
  private _attachPointerInputHook(): void {
    this._attachOnce('pointer-input', (engine) => {
      this._hookSubs.push(
        engine.events.on(EngineEvent.POINTER_TAP, () => this._events.emit('pointer-input', undefined)),
        engine.events.on(EngineEvent.POINTER_DRAG_START, () => this._events.emit('pointer-input', undefined)),
      )
      return true
    })
  }
}
