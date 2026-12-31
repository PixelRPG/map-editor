import type { EventEmitter, Scene } from 'excalibur'
import { runEdit } from '../commands/run-edit.ts'
import type { Command } from '../commands/types.ts'
import { mayChangeInRun } from '../play-line/edit-in-run.ts'
import { UndoStackComponent } from '../components/index.ts'
import { EngineEvent, type EngineEventMap } from '../types/index.ts'
import { SessionState } from '../utils/session-state.ts'
import { mirrorChange } from './layer-flag-event.ts'
import { finishStroke } from './open-stroke.ts'
import { isBuiltInRun } from './runtime-mode.ts'

/**
 * Single-owner command dispatch: apply the command, push it onto the
 * session-singleton's `UndoStackComponent`, notify subscribers, and
 * emit `COMMAND_EXECUTED` so the collab `SessionController` can relay
 * the operation to peers.
 *
 * `Engine.executeCommand` and `TileEditorSystem.dispatchCommand` both
 * call this: without the `COMMAND_EXECUTED` at the end an edit works here
 * and never reaches a friend.
 *
 * Mid-stack truncation: if the user previously undid and the cursor
 * is short of `commands.length`, the redo tail is dropped (the
 * abandoned branch cannot be re-redone).
 *
 * Mutation strategy: when an existing stack is present, the helper
 * mutates `commands` + `cursor` in place and uses
 * `SessionState.notifyMutation` rather than re-`set`ing the wrapper.
 * Same-instance equality on the undo bus drops redundant updates and
 * one paint per click would otherwise allocate fresh wrappers.
 *
 * `origin` is the initiating actor when it isn't the local human
 * user (e.g. `ASSISTANT_PEER_ID` for AI-collaborator edits). It is
 * forwarded on `COMMAND_EXECUTED` so the collab layer can stamp it
 * onto the outgoing `Operation.origin`. The undo-stack push is
 * deliberately origin-agnostic: AI-initiated commands land on the
 * SAME stack as the user's own edits so the human can always Ctrl+Z
 * an AI mistake (see docs/concepts/ai-collaborator.md § attribution).
 *
 * `partOf` is the step just made that `command` belongs to: it gets no step
 * of its own, and `CommandHistory` undoes and does both together.
 *
 * Whoever builds while friends play on changes the ground and the things on it
 * (`mayChangeInRun`): any other command is passed over and said, on the console
 * and as `EDIT_WAITS` for a host that tells the person.
 */
export function executeCommandOnScene(
  scene: Scene,
  events: EventEmitter<EngineEventMap>,
  command: Command,
  origin?: string,
  partOf?: Command,
): void {
  if (isBuiltInRun(scene) && !mayChangeInRun(command)) {
    console.warn(
      `[edit] ${command.kind} waits for the end of the run: only the ground and the things change while it goes on`,
    )
    events.emit(EngineEvent.EDIT_WAITS, { kind: command.kind })
    return
  }
  // Somebody else's edit must not take the brush out of a person's hand.
  finishStroke(scene, { goOn: origin !== undefined })
  runEdit(command, 'apply', scene, { isOwn: true })

  if (partOf) {
    events.emit(EngineEvent.COMMAND_EXECUTED, { command, origin, partOf })
    mirrorChange(events, command, 'apply')
    return
  }

  const existing = SessionState.get(scene, UndoStackComponent)
  const abandoned = existing?.commands.slice(existing.cursor) ?? []
  if (existing) {
    existing.commands = existing.commands.slice(0, existing.cursor)
    existing.commands.push(command)
    existing.cursor = existing.commands.length
    SessionState.notifyMutation(scene, existing)
  } else {
    SessionState.set(scene, new UndoStackComponent([command], 1))
  }

  events.emit(EngineEvent.COMMAND_EXECUTED, { command, origin, abandoned })
  mirrorChange(events, command, 'apply')
}
