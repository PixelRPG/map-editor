import { resolve } from '../instance-routing.ts'
import { fail, type ToolResult } from '../tool-result.ts'

/**
 * Errors GDBus raises when nothing owns the name we dialled — i.e. the
 * editor instance simply is not running, which is the one failure an agent
 * can act on itself.
 */
const NOT_RUNNING = /ServiceUnknown|NameHasNoOwner|was not provided by any|StartServiceByName/

/**
 * The editor runs and has no Control object, for nobody asked for one
 * (`apps/maker-gjs/src/services/control-door.ts`). The words around the path
 * are in the language of the person, the path is not in what a missing method says.
 */
const DOOR_SHUT = /UnknownMethod:.*\/control\b/

/** Strips GDBus's wrapper ("GDBus.Error:…JSError…: <original message>") off a remote throw. */
const REMOTE_MESSAGE = /GDBus\.Error:[^\s:]*:\s*([\s\S]+)/

/**
 * Prefixes the Control service throws with for rejections the agent is
 * meant to read verbatim: assistant-paused (the user paused the AI;
 * mutating calls are rejected until the user resumes), human-only-action
 * (win.toggle-assistant-paused is the user's switch — never driveable from
 * here), no-engine / nothing-to-undo / nothing-to-redo (the call would have
 * been a silent no-op), unsaved-changes (the open project holds a change that
 * could not be saved, and the call would replace that project).
 */
const EDITOR_REJECTION =
  /^(assistant-paused|human-only-action|no-engine|nothing-to-undo|nothing-to-redo|unsaved-changes):/

/** What a failed Control call turned out to be. */
export type DbusFailure =
  /** Nothing owns the bus name — the instance is not running. */
  | { kind: 'not-running' }
  /** It runs, and listens to no other program. */
  | { kind: 'door-shut' }
  /** The editor answered with a typed rejection; `message` is its own wording. */
  | { kind: 'rejected'; message: string }
  /** Anything else; `message` is the remote message when there was one, else the raw error. */
  | { kind: 'failed'; message: string }

/** Classify a D-Bus error message. Pure — the wording it produces is asserted in the spec. */
export function classifyDbusError(message: string): DbusFailure {
  if (NOT_RUNNING.test(message)) return { kind: 'not-running' }
  if (DOOR_SHUT.test(message)) return { kind: 'door-shut' }
  const remote = REMOTE_MESSAGE.exec(message)?.[1]?.trim()
  if (remote && EDITOR_REJECTION.test(remote)) return { kind: 'rejected', message: remote }
  return { kind: 'failed', message: remote ?? message }
}

/**
 * Turn a rejected Control call into the tool answer the agent sees. Typed
 * editor-side rejections surface their own descriptive message instead of
 * the D-Bus noise wrapped around it.
 */
export function dbusError(error: unknown, label?: string): ToolResult {
  const message = error instanceof Error ? error.message : String(error)
  const failure = classifyDbusError(message)
  if (failure.kind === 'rejected') return fail(failure.message)
  if (failure.kind === 'failed') return fail(`D-Bus call failed: ${failure.message}`)
  const { label: which, busName } = resolve(label)
  if (failure.kind === 'door-shut') {
    return fail(
      `The PixelRPG Maker instance "${which}" runs, but it does not listen to other programs. ` +
        (which === 'default'
          ? 'Ask the user to close it, then start it with `gjsify workspace @pixelrpg/maker-gjs run start:control`.'
          : 'Ask the user to close it, then launch it with the launch_instance tool.'),
    )
  }
  return fail(
    `The PixelRPG Maker instance "${which}" is not running on the session bus (${busName}). ` +
      (which === 'default'
        ? 'Start it with `gjsify workspace @pixelrpg/maker-gjs run start:control`.'
        : 'Launch it with the launch_instance tool first.') +
      ` (D-Bus error: ${message})`,
  )
}
