import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import { addAction } from './action-registry.ts'

/** What the collaboration actions need from the window. */
export interface SessionActionsContext {
  presentShareDialog(): void
  /** "Join a game", with and without an open one. */
  presentJoinDialog(): void
  /** The single source of truth for the user's pause switch. */
  setAssistantPaused(paused: boolean): void
  /** Push-down cache on the engine — gates its canvas edit channel. */
  setEngineAssistantPaused(paused: boolean): void
  /** Mirror onto the collaborators bar's AI control. */
  setViewAssistantPaused(paused: boolean): void
}

/**
 * Collaboration actions.
 *
 * `share-session` starts disabled — the mode rail's share button binds to
 * it, so it greys out until a project is open.
 *
 * `toggle-assistant-paused` is HUMAN-ONLY: the Control plane rejects
 * driving it, because the AI must not un-pause itself (see
 * `assistant-pause-policy.ts` and ai-collaborator.md § Pause contract).
 */
export function installSessionActions(
  group: Gio.SimpleActionGroup,
  ctx: SessionActionsContext,
): { share: Gio.SimpleAction; assistantPaused: Gio.SimpleAction } {
  const share = new Gio.SimpleAction({ name: 'share-session' })
  share.set_enabled(false)
  share.connect('activate', () => ctx.presentShareDialog())
  addAction(group, share)

  const join = new Gio.SimpleAction({ name: 'join-session' })
  join.connect('activate', () => ctx.presentJoinDialog())
  addAction(group, join)

  const assistantPaused = Gio.SimpleAction.new_stateful(
    'toggle-assistant-paused',
    null,
    GLib.Variant.new_boolean(false),
  )
  assistantPaused.connect('activate', () => {
    assistantPaused.change_state(GLib.Variant.new_boolean(!(assistantPaused.get_state()?.get_boolean() ?? false)))
  })
  assistantPaused.connect('change-state', (action, value) => {
    action.set_state(value!)
    const paused = value!.get_boolean()
    ctx.setAssistantPaused(paused)
    ctx.setEngineAssistantPaused(paused)
    ctx.setViewAssistantPaused(paused)
  })
  addAction(group, assistantPaused)

  // Returned so Together's AI switch can drive the SAME action rather
  // than call `setAssistantPaused` beside it: the action owns the state
  // the menu item and the roster chip both read, and a second writer is
  // how the switch and the chip end up disagreeing.
  return { share, assistantPaused }
}
