import { EngineEvent, type EngineEventMap, type EngineStatus, type Engine as ExcaliburEngine } from '@pixelrpg/engine'
import type { EventEmitter, Subscription } from 'excalibur'

/** The widget-side sink an engine's events are relayed onto. */
export interface EngineEventSink {
  /** Typed relay for engine-aware consumers. */
  events: EventEmitter<EngineEventMap>
  /** GObject signal emit — a single extracted field per event, for Blueprint binds. */
  emit(signal: string, ...args: unknown[]): void
  /** Mirror of `EngineEvent.STATUS_CHANGED`, exposed as a plain widget field. */
  status: EngineStatus
}

/**
 * Relay every engine event onto `sink`.
 *
 * Each event goes to the sink's own `EventEmitter` (typed payload for
 * engine-aware consumers) and — where a single field carries the meaning
 * — also out as a GObject signal for Blueprint bindings + classic signal
 * handlers.
 *
 * Returns the subscriptions so the caller can release them on teardown.
 */
export function forwardEngineEvents(engine: ExcaliburEngine, sink: EngineEventSink): Subscription[] {
  const fwd = <K extends keyof EngineEventMap>(event: K, gobjectArg?: (payload: EngineEventMap[K]) => unknown) =>
    engine.events.on(event, (p) => {
      sink.events.emit(event, p)
      if (gobjectArg) sink.emit(event, gobjectArg(p))
    })

  return [
    engine.events.on(EngineEvent.STATUS_CHANGED, (p) => {
      // STATUS_CHANGED additionally drives `sink.status` (a GObject
      // property), so it stays out of the `fwd` factory.
      sink.status = p.status
      sink.events.emit(EngineEvent.STATUS_CHANGED, p)
      sink.emit(EngineEvent.STATUS_CHANGED, p.status)
    }),
    fwd(EngineEvent.PROJECT_LOADED, (p) => p.projectPath),
    fwd(EngineEvent.MAP_LOADED, (p) => p.mapId),
    fwd(EngineEvent.ERROR, (p) => p.message),
    fwd(EngineEvent.TILE_CLICKED),
    fwd(EngineEvent.TILE_HOVERED),
    fwd(EngineEvent.TILE_PLACED),
    fwd(EngineEvent.TILE_PICKED),
    // A frame drawn on the map: the host arms the piece, brings its sheets, says what stayed behind.
    fwd(EngineEvent.PIECE_TAKEN),
    fwd(EngineEvent.PIECE_SHEETS_WANTED),
    fwd(EngineEvent.PIECE_LAID),
    fwd(EngineEvent.LAYER_WANTED),
    fwd(EngineEvent.THING_NOT_ERASED),
    fwd(EngineEvent.MAP_EDGE_DRAGGED),
    // Select-tool canvas picks — without this relay the host never
    // hears about them and the Objects-list / Props sync stays dead.
    fwd(EngineEvent.PLACEMENT_SELECTED),
    // Long press on a placement — the host turns this into the context
    // menu at the finger. Typed relay only: the payload's meaning is
    // the placement AND where it was touched, which no single GObject
    // argument carries.
    fwd(EngineEvent.PLACEMENT_CONTEXT_REQUESTED),
    fwd(EngineEvent.GROUND_CONTEXT_REQUESTED),
    // The tap that says where a thing moves to, and where a door leads.
    // The engine only asks; without the relay the host never answers.
    fwd(EngineEvent.PLACEMENT_MOVE_REQUESTED),
    fwd(EngineEvent.ROUND_STOP_REQUESTED),
    fwd(EngineEvent.WAY_TILE_REQUESTED),
    fwd(EngineEvent.ARRIVAL_PICK_REQUESTED),
    // Layer eye/padlock mirroring — fires on every application path
    // of the layer-flag commands (local, undo/redo, remote peer), so
    // the host's Layers tab follows changes it didn't originate.
    fwd(EngineEvent.LAYER_FLAG_CHANGED),
    // Layer LIST mirroring (add / reorder / change of plane) — same
    // every-path contract, so the Layers tab re-reads the map after a
    // remote peer's move or an undo it didn't originate.
    fwd(EngineEvent.LAYER_LIST_CHANGED),
    // Things placed, changed or removed, on every path: the host's lists of them by name.
    fwd(EngineEvent.PLACEMENTS_CHANGED),
    // An undo that was over left a friend's work after all: the host says so.
    fwd(EngineEvent.FRIENDS_WORK_KEPT),
    // Every edit of the map, on every path: done or redone here, undone
    // here, and either one by a peer. The host saves the map on these.
    fwd(EngineEvent.COMMAND_EXECUTED),
    fwd(EngineEvent.COMMAND_REVERTED),
    fwd(EngineEvent.REMOTE_COMMAND_APPLIED),
    // One that waits for the end of the run was not done: the host says why.
    fwd(EngineEvent.EDIT_WAITS),
    // A thing went off in a run: the host ticks off the first steps on it.
    fwd(EngineEvent.TRIGGER_FIRED),
    // Runtime event-script effects (playtest). The `EventActionSystem`
    // emits these on `TRIGGER_FIRED`; the host surfaces them (toasts
    // today — an inventory / audio layer later). Text is drawn in-game.
    fwd(EngineEvent.ITEM_PICKED_UP),
    // Nothing to give: the host tells the author why, in a test run.
    fwd(EngineEvent.ITEM_MISSING),
    fwd(EngineEvent.TARGET_MISSING),
    fwd(EngineEvent.WORDS_MISSING),
    fwd(EngineEvent.WAY_BLOCKED),
    // What a player holds or wears; the host merges an auto-equip into the pickup toast.
    fwd(EngineEvent.EQUIPMENT_CHANGED),
    // What a bag or purse holds; the Game memory panel re-reads on both.
    fwd(EngineEvent.INVENTORY_CHANGED),
    fwd(EngineEvent.GOLD_CHANGED),
    fwd(EngineEvent.FLAG_SET),
    // Whom a player talked to and who comes along, for the same panel.
    fwd(EngineEvent.TALK_FINISHED),
    fwd(EngineEvent.QUESTION_ANSWERED),
    fwd(EngineEvent.FRIEND_JOIN_REQUESTED),
    fwd(EngineEvent.FRIEND_LEAVE_REQUESTED),
    fwd(EngineEvent.PLAY_SFX_REQUESTED),
    // The text box is gone: toasts that waited behind it may come.
    fwd(EngineEvent.DIALOGUE_CLOSED),
    // The story is told: the host asks what the game is to be called.
    fwd(EngineEvent.ENDING_REACHED),
    // The player confirmed "Quit" in the pause menu; the host ends the run.
    fwd(EngineEvent.QUIT_REQUESTED),
    // The slots were read again: after a save, a load and a copy put back. The Game memory panel shows them.
    fwd(EngineEvent.SAVE_SLOTS_READ),
    // The two "the human touched the canvas" events, relayed so the host
    // can drop camera-follow the moment its owner takes the wheel back.
    // It has to be these and not `COMMAND_EXECUTED`: the in-process AI
    // assistant executes through the same engine, so a command-based
    // cancel would stop following the AI on the AI's own first edit.
    // `PointerGestureSystem` emits both only from real pointer input.
    // Typed relay only — a tap carries a point, not one field.
    fwd(EngineEvent.POINTER_TAP),
    fwd(EngineEvent.POINTER_DRAG_START),
  ]
}
