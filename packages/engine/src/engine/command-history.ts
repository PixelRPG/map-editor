import type { EventEmitter } from 'excalibur'
import type { Command, HistoryStep } from '../commands/index.ts'
import { liftNow } from '../commands/lift.ts'
import { cellsNow, TileCommand } from '../commands/paint-tile.command.ts'
import { ResizeMapCommand } from '../commands/resize-map.command.ts'
import { runEdit } from '../commands/run-edit.ts'
import { UndoStackComponent } from '../components/index.ts'
import { mayEditNow } from '../play-line/edit-in-run.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { executeCommandOnScene } from '../services/command-dispatch.ts'
import { type FriendsWork, markOwn, takeNews } from '../services/friends-work.ts'
import { mirrorChange } from '../services/layer-flag-event.ts'
import { finishStroke, underStroke } from '../services/open-stroke.ts'
import { whenBuildingInRunTurns } from '../services/runtime-mode.ts'
import { editNameOf } from '../services/edit-names.ts'
import { tileHistoryOf } from '../services/tile-history.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { applyUnder, onClosedMap, type DecodedOperation, type OwnEdit } from '../sync/apply-operation.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { EditHistories, type JoinedCommand } from '../utils/edit-histories.ts'
import { sameJsonValue } from '../utils/json-edit.ts'
import { canRedo, canUndo } from '../utils/undo-stack.utils.ts'
import { type ActiveSceneAccessor, rebindOnMapLoaded } from './scene-binding.ts'
import { carefulStep } from './careful-step.ts'
import { outlineOf, stillPossible } from './step-effect.ts'

/** What came of a step; without a `command` nothing of it was left to do. */
type Outcome = Omit<HistoryStep, 'command'> & { command?: Command }
/** What became of the map, and what puts it back. */
type Change = HistoryStep & { readonly lift: Command | null }
const UNDONE: Outcome = { changed: false }

/** How {@link CommandHistory} reaches the maps that are not on screen. */
export interface HistoryMaps {
  currentMapId(): string | null
  /** The map with its data up to date, or `null` when the project has none of this id any more. */
  closedMap(mapId: string): MapResource | null
  /** Do something with such a map: in its world while somebody plays on it, else with its data. Without it always the data. */
  on?<T>(map: MapResource, work: (scene: MapScene) => T): T
}

/**
 * The op-log: every mutation of scene/map state enters here as a
 * {@link Command}, so undo, redo and the peer relay all read from one
 * vocabulary (see AGENTS.md § Transport-ready primitives).
 *
 * Four entry points apply or revert a command — local execute, undo,
 * redo, and the remote path — and each has its own emit
 * contract:
 *
 *  - local execute / redo emit `COMMAND_EXECUTED`, undo emits
 *    `COMMAND_REVERTED`: the collab `SessionController` relays those to
 *    peers.
 *  - the remote path emits `REMOTE_COMMAND_APPLIED` instead, and pushes
 *    nothing onto the stack — relaying a received op back would bounce
 *    indefinitely, and each peer owns its own undo history.
 *
 * None of them loses a stroke that is being drawn: an own command, undo or
 * redo comes after it, somebody else's goes in under it (`open-stroke.ts`).
 *
 * All four end with the layer mirror, because the inspector's
 * eye/padlock — and, for add / reorder / change-of-plane, its row
 * order — has to follow a layer change regardless of which path
 * produced it — including the remote ones that deliberately stay off
 * `COMMAND_EXECUTED`.
 */
export class CommandHistory {
  private histories = new EditHistories()
  /** Whether a friend builds along, see `carefulStep`. */
  isWatched = false

  constructor(
    private readonly activeScene: ActiveSceneAccessor,
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly maps: HistoryMaps = { currentMapId: () => null, closedMap: () => null },
  ) {
    // The first to hear it, so everybody else finds the map with its steps.
    events.on(EngineEvent.MAP_LOADED, ({ mapId }) => this.showStepsOf(mapId))
    events.on(EngineEvent.STEP_BACK_WANTED, ({ command, done }) => {
      if (this.next('undo') !== command) return
      const step = this.step('revert')
      if (!step) return
      if (step.changed && !step.kept) done()
      // Half of it stays for a friend's sake: then all of it does.
      else this.step('redo')
    })
    events.on(EngineEvent.COMMAND_EXECUTED, ({ command, partOf, redo, abandoned = [] }) => {
      if (redo) return
      const here = this.maps.currentMapId()
      if (partOf) {
        if (here !== null) this.histories.join(partOf, { mapId: here, command })
        return
      }
      const left = here === null ? [] : abandoned.map((command) => ({ mapId: here, command }))
      this.settle([...left, ...this.histories.trim()])
    })
  }

  /** No step here leads to these commands any more. */
  private settle(gone: readonly JoinedCommand[]): void {
    const edits = Map.groupBy(
      gone.filter(({ command }) => command instanceof TileCommand || command instanceof ResizeMapCommand),
      ({ mapId }) => mapId,
    )
    for (const [mapId, commands] of edits) {
      const names = commands.map(({ command }) => editNameOf(command))
      const map = this.mapOf(mapId)
      if (map) tileHistoryOf(map.mapData).settle(names)
      this.events.emit(EngineEvent.EDITS_SETTLED, { mapId, edits: names })
    }
  }

  private mapOf(mapId: string): MapResource | null {
    const onScreen = mapId === this.maps.currentMapId() ? this.activeScene()?.mapResource : null
    return onScreen ?? this.maps.closedMap(mapId)
  }

  /** Where the steps are kept, for a host whose project outlives this engine. Set it before a map is opened. */
  keepIn(histories: EditHistories): void {
    this.histories = histories
  }

  private showStepsOf(mapId: string): void {
    const scene = this.activeScene()
    if (!scene) return
    SessionState.set(scene, this.histories.open(mapId))
    this.tellNews(scene)
  }

  /**
   * Make `command`, which was done on `mapId` already, part of the newest step
   * here: one undo takes both back, one redo does both again. For a choice
   * that changes two maps. It is no step of `mapId` any more. If it is the newest
   * step here itself, it becomes part of the one before.
   */
  joinNewest(mapId: string, command: Command): void {
    const ctx = this.context()
    const newest = this.next('undo')
    const step = newest === command ? ctx?.stack.commands[ctx.stack.cursor - 2] : newest
    if (!ctx || !step) return
    this.histories.join(step, { mapId, command })
    SessionState.notifyMutation(ctx.scene, ctx.stack)
  }

  /** Whether any of them changed its map, and what of the friend's work stayed. */
  private stepJoined(step: Command, direction: 'redo' | 'revert', origin?: string): Omit<Outcome, 'command'> {
    let changed = false
    let kept: FriendsWork | undefined
    const parts = this.histories.joinedTo(step)
    for (const { mapId, command } of direction === 'revert' ? parts.toReversed() : parts) {
      const scene = this.activeScene()
      const onScreen = scene && mapId === this.maps.currentMapId()
      const map = onScreen ? scene.mapResource : this.maps.closedMap(mapId)
      if (!stillPossible(command, direction, this.histories.project, map?.mapData)) continue
      if (onScreen) {
        const done = this.run(scene, command, direction, origin)
        changed ||= done.changed
        kept ??= done.kept
        continue
      }
      if (!map) continue
      const { lift, ...done } = (this.maps.on ?? onClosedMap)(map, (closed) => this.change(closed, command, direction))
      changed ||= done.changed
      kept ??= done.kept
      if (!done.kept) this.report(done.command, direction, { origin, mapId, ...(lift ? { lift } : {}) })
    }
    return { changed, kept }
  }

  /**
   * Apply `command` and push it onto the undo stack, truncating any
   * abandoned redo tail. `origin` attributes the mutation to an actor
   * other than the local user; it rides `COMMAND_EXECUTED` so peers can
   * show "AI" instead of the hosting user. The stack push stays
   * origin-agnostic — AI edits land on the host's stack so the human
   * can Ctrl+Z an AI mistake.
   */
  execute(command: Command, origin?: string, partOf?: Command): boolean {
    const scene = this.activeScene()
    return scene !== null && executeCommandOnScene(scene, this.events, command, origin, partOf)
  }

  /**
   * Do an edit received from a peer: no stack push, no relay. `own` are edits
   * of ours the peer had not seen, oldest first; they stay on top.
   */
  applyRemote(edit: DecodedOperation, own: readonly OwnEdit[] = []): void {
    const scene = this.activeScene()
    if (!scene) return
    underStroke(scene, () => applyUnder(scene, edit, own))
    // Tiles of ours stay where they are, so there is nothing to tell of them.
    const again = own.filter(({ command }) => !(command instanceof TileCommand))
    for (const { command, direction, origin } of [edit, ...again]) {
      this.events.emit(EngineEvent.REMOTE_COMMAND_APPLIED, { command, direction, origin })
      mirrorChange(this.events, command, direction, true)
    }
    this.tellNews(scene)
  }

  /** A layer can come back, or an undo turn out to have changed nothing, by an edit that says nothing of it. */
  private tellNews(scene: MapScene): void {
    const map = scene.mapResource?.mapData
    if (!map) return
    const { back, kept } = takeNews(map)
    for (const layerId of back) {
      this.events.emit(EngineEvent.LAYER_LIST_CHANGED, { layerId })
      const thing = map.objectPlacements?.find((one) => one.layerId === layerId)
      if (thing) this.events.emit(EngineEvent.PLACEMENTS_CHANGED, { placementId: thing.id, byPeer: true })
    }
    for (const work of kept) this.events.emit(EngineEvent.FRIENDS_WORK_KEPT, { work })
  }

  /** Revert the most recent applied command. No-op at the stack floor. */
  undo(origin?: string): boolean {
    return this.step('revert', origin) !== null
  }

  /**
   * Re-apply the next command in the stack. Bypasses
   * {@link executeCommandOnScene} because the command is already on the
   * stack — only the apply + relay halves are wanted, not a fresh push.
   */
  redo(origin?: string): boolean {
    return this.step('redo', origin) !== null
  }

  /**
   * {@link undo} or {@link redo}, telling what came of it. A step that can do
   * nothing any more is used up all the same: another one in its place would
   * be a change nobody asked for. The peers get it too, for a peer that has
   * more edits in may still find something to do.
   */
  step(direction: 'redo' | 'revert', origin?: string): HistoryStep | null {
    if (origin === undefined) this.finishStroke()
    const ctx = this.context()
    const step = this.next(direction === 'revert' ? 'undo' : 'redo')
    if (!ctx || !step) return null
    // It stays the next step: it waits for the end of the run.
    if (!this.mayStep(direction)) return null
    // What was done last goes first, or a layer would be gone before the tiles on it.
    const before = direction === 'revert' ? this.stepJoined(step, direction, origin) : null
    const command = stillPossible(step, direction, this.histories.project, ctx.scene.mapResource?.mapData)
    const { command: done, changed, kept } = command ? this.run(ctx.scene, command, direction, origin) : UNDONE
    ctx.stack.cursor += direction === 'revert' ? -1 : 1
    SessionState.notifyMutation(ctx.scene, ctx.stack)
    const joined = before ?? this.stepJoined(step, direction, origin)
    const stayed = kept ?? joined.kept
    return { command: done ?? step, changed: changed || joined.changed, ...(stayed ? { kept: stayed } : {}) }
  }

  /**
   * Whether the next step that way can be taken now, with every part of it (`mayEditNow`).
   */
  mayStep(direction: 'redo' | 'revert'): boolean {
    const ctx = this.context()
    const step = this.next(direction === 'revert' ? 'undo' : 'redo')
    if (!ctx || !step) return false
    const parts = [step, ...this.histories.joinedTo(step).map(({ command }) => command)]
    return parts.every((command) => mayEditNow(ctx.scene, command))
  }

  /** Do one half of `step` on the map on screen and tell everybody. */
  private run(scene: MapScene, step: Command, direction: 'redo' | 'revert', origin?: string): Outcome {
    let done: Change = { command: step, changed: false, lift: null }
    underStroke(scene, () => {
      done = this.change(scene, step, direction)
    })
    const { command, changed, kept, lift } = done
    if (kept) return { command, changed, kept }
    this.report(command, direction, { origin, ...(lift ? { lift } : {}) })
    mirrorChange(this.events, command, direction)
    this.tellNews(scene)
    return { command, changed }
  }

  /** Do one half of `step` in `scene`, unless the friend has worked on what it would take. */
  private change(scene: MapScene, step: Command, direction: 'redo' | 'revert'): Change {
    const careful = carefulStep(scene, step, direction, this.isWatched)
    if ('kept' in careful) return { command: step, changed: false, kept: careful.kept, lift: null }
    const { command } = careful
    markOwn(command)
    if (command instanceof ResizeMapCommand) command.refresh(scene.mapResource, direction)
    const lift = liftNow(scene, command)
    const look = () => cellsNow(scene, command) ?? outlineOf(scene.mapResource?.mapData)
    const before = look()
    runEdit(command, direction, scene)
    return { command, changed: !sameJsonValue(look(), before), lift }
  }

  /** Tell the peers' relay and whoever else follows the map. */
  private report(
    command: Command,
    direction: 'redo' | 'revert',
    rest: { origin?: string; mapId?: string; lift?: Command },
  ): void {
    if (direction === 'revert') this.events.emit(EngineEvent.COMMAND_REVERTED, { command, ...rest })
    else this.events.emit(EngineEvent.COMMAND_EXECUTED, { command, redo: true, ...rest })
  }

  /** See {@link finishStroke}. With `goOn` the finger draws on, as the next step. */
  finishStroke(goOn = false): void {
    const scene = this.activeScene()
    if (scene) finishStroke(scene, { goOn })
  }

  /** The command {@link undo} or {@link redo} would act on next. */
  next(direction: 'undo' | 'redo'): Command | null {
    const stack = this.context()?.stack
    if (!stack) return null
    return stack.commands[direction === 'undo' ? stack.cursor - 1 : stack.cursor] ?? null
  }

  canUndo(): boolean {
    const stack = this.context()?.stack
    return stack ? canUndo(stack) && this.mayStep('revert') : false
  }

  canRedo(): boolean {
    const stack = this.context()?.stack
    return stack ? canRedo(stack) && this.mayStep('redo') : false
  }

  /**
   * Subscribe to stack changes on the active scene. Fires once with the
   * present snapshot (`false, false` without a scene) and again on every
   * mutation; rebinds across map switches so subscribers keep
   * `win.undo` / `win.redo` enabled-state in sync without re-registering.
   */
  onChanged(cb: (state: { canUndo: boolean; canRedo: boolean }) => void): () => void {
    return rebindOnMapLoaded(this.events, () => {
      const scene = this.activeScene()
      if (!scene) {
        cb({ canUndo: false, canRedo: false })
        return null
      }
      const tell = () => cb({ canUndo: this.canUndo(), canRedo: this.canRedo() })
      let isTold = false
      const stops = [
        SessionState.subscribe(scene, UndoStackComponent, tell),
        // A step that is no ground waits while somebody builds in a run ({@link mayStep}). The stack has told the first time.
        whenBuildingInRunTurns(scene, () => {
          if (isTold) tell()
          isTold = true
        }),
      ]
      return () => {
        for (const stop of stops) stop()
      }
    })
  }

  /** `(scene, stack)` for the active map, or `null` when either is missing. */
  private context(): { scene: MapScene; stack: UndoStackComponent } | null {
    const scene = this.activeScene()
    if (!scene) return null
    const stack = SessionState.get(scene, UndoStackComponent)
    if (!stack) return null
    return { scene, stack }
  }
}
