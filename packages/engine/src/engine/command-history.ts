import type { EventEmitter } from 'excalibur'
import type { Command } from '../commands/index.ts'
import { UndoStackComponent } from '../components/index.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { executeCommandOnScene } from '../services/command-dispatch.ts'
import { mirrorChange } from '../services/layer-flag-event.ts'
import { finishStroke, underStroke } from '../services/open-stroke.ts'
import type { MapScene } from '../scenes/map.scene.ts'
import { applyToClosedMap } from '../sync/apply-operation.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { canRedo, canUndo } from '../utils/undo-stack.utils.ts'
import { type ActiveSceneAccessor, rebindOnMapLoaded } from './scene-binding.ts'

/** How {@link CommandHistory} reaches the maps that are not on screen. */
export interface HistoryMaps {
  currentMapId(): string | null
  /** The map with its data up to date, or `null` when the project has none of this id any more. */
  closedMap(mapId: string): MapResource | null
}

/** A command that belongs to a step but is not on the stack itself. */
interface JoinedCommand {
  readonly mapId: string
  readonly command: Command
}

/**
 * The op-log: every mutation of scene/map state enters here as a
 * {@link Command}, so undo, redo and the peer relay all read from one
 * vocabulary (see AGENTS.md § Transport-ready primitives).
 *
 * Four entry points apply or revert a command — local execute, undo,
 * redo, and the two remote-op paths — and each has its own emit
 * contract:
 *
 *  - local execute / redo emit `COMMAND_EXECUTED`, undo emits
 *    `COMMAND_REVERTED`: the collab `SessionController` relays those to
 *    peers.
 *  - the remote paths emit `REMOTE_COMMAND_APPLIED` instead, and push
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
  /** What undo and redo of a step take along, by the command that is on the stack. */
  private readonly joined = new WeakMap<Command, JoinedCommand[]>()

  constructor(
    private readonly activeScene: ActiveSceneAccessor,
    private readonly events: EventEmitter<EngineEventMap>,
    private readonly maps: HistoryMaps = { currentMapId: () => null, closedMap: () => null },
  ) {}

  /**
   * Make `command`, which was done on `mapId` already, part of the newest step
   * here: one undo takes both back, one redo does both again. For a choice
   * that changes two maps, whose stacks know nothing of each other.
   */
  joinNewest(mapId: string, command: Command): void {
    const ctx = this.context()
    const newest = this.next('undo')
    if (!ctx || !newest || newest === command) return
    // On the same map it was a step of its own.
    const at = ctx.stack.commands.indexOf(command)
    if (at >= 0) {
      ctx.stack.commands.splice(at, 1)
      ctx.stack.cursor -= 1
      SessionState.notifyMutation(ctx.scene, ctx.stack)
    }
    this.joined.set(newest, [...(this.joined.get(newest) ?? []), { mapId, command }])
  }

  private stepJoined(step: Command, direction: 'apply' | 'revert', origin?: string): void {
    for (const { mapId, command } of this.joined.get(step) ?? []) {
      const scene = this.activeScene()
      if (scene && mapId === this.maps.currentMapId()) {
        underStroke(scene, () => (direction === 'revert' ? command.revert(scene) : command.apply(scene)))
      } else {
        const map = this.maps.closedMap(mapId)
        if (!map) continue
        applyToClosedMap(map, { command, direction })
      }
      const event = direction === 'revert' ? EngineEvent.COMMAND_REVERTED : EngineEvent.COMMAND_EXECUTED
      this.events.emit(event, { command, origin, mapId })
    }
  }

  /**
   * Apply `command` and push it onto the undo stack, truncating any
   * abandoned redo tail. `origin` attributes the mutation to an actor
   * other than the local user; it rides `COMMAND_EXECUTED` so peers can
   * show "AI" instead of the hosting user. The stack push stays
   * origin-agnostic — AI edits land on the host's stack so the human
   * can Ctrl+Z an AI mistake.
   */
  execute(command: Command, origin?: string): void {
    const scene = this.activeScene()
    if (!scene) return
    executeCommandOnScene(scene, this.events, command, origin)
  }

  /** Apply a command received from a peer: no stack push, no relay. */
  applyRemote(command: Command, origin?: string): void {
    const scene = this.activeScene()
    if (!scene) return
    underStroke(scene, () => command.apply(scene))
    this.events.emit(EngineEvent.REMOTE_COMMAND_APPLIED, { command, direction: 'apply', origin })
    mirrorChange(this.events, command, 'apply', true)
  }

  /** Revert a command received from a peer that undid it on its side. */
  revertRemote(command: Command, origin?: string): void {
    const scene = this.activeScene()
    if (!scene) return
    underStroke(scene, () => command.revert(scene))
    this.events.emit(EngineEvent.REMOTE_COMMAND_APPLIED, { command, direction: 'revert', origin })
    mirrorChange(this.events, command, 'revert', true)
  }

  /** Revert the most recent applied command. No-op at the stack floor. */
  undo(origin?: string): boolean {
    if (origin === undefined) this.finishStroke()
    const ctx = this.context()
    if (!ctx || !canUndo(ctx.stack)) return false
    const command = ctx.stack.commands[ctx.stack.cursor - 1]
    if (!command) return false
    underStroke(ctx.scene, () => command.revert(ctx.scene))
    ctx.stack.cursor -= 1
    SessionState.notifyMutation(ctx.scene, ctx.stack)
    this.events.emit(EngineEvent.COMMAND_REVERTED, { command, origin })
    mirrorChange(this.events, command, 'revert')
    this.stepJoined(command, 'revert', origin)
    return true
  }

  /**
   * Re-apply the next command in the stack. Bypasses
   * {@link executeCommandOnScene} because the command is already on the
   * stack — only the apply + relay halves are wanted, not a fresh push.
   */
  redo(origin?: string): boolean {
    if (origin === undefined) this.finishStroke()
    const ctx = this.context()
    if (!ctx || !canRedo(ctx.stack)) return false
    const command = ctx.stack.commands[ctx.stack.cursor]
    if (!command) return false
    underStroke(ctx.scene, () => command.apply(ctx.scene))
    ctx.stack.cursor += 1
    SessionState.notifyMutation(ctx.scene, ctx.stack)
    this.events.emit(EngineEvent.COMMAND_EXECUTED, { command, origin })
    mirrorChange(this.events, command, 'apply')
    this.stepJoined(command, 'apply', origin)
    return true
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
    return stack ? canUndo(stack) : false
  }

  canRedo(): boolean {
    const stack = this.context()?.stack
    return stack ? canRedo(stack) : false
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
      return SessionState.subscribe(scene, UndoStackComponent, (stack) => {
        cb({ canUndo: stack ? canUndo(stack) : false, canRedo: stack ? canRedo(stack) : false })
      })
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
