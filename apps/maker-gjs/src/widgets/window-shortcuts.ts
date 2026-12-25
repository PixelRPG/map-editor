import type Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'

import { takenFromGame, WINDOW_SHORTCUTS } from '../actions/accels.ts'
import { onePerPress } from './one-per-press.ts'

/** What the window's keys need to know, asked at the moment of each press. */
export interface WindowShortcutsHost {
  /** One back step; `false` when there was nothing to undo. */
  performBack(byEsc?: boolean): boolean
  /** Pause the run or go on with it; `false` when neither happened. */
  togglePause(): boolean
  /** Delete the thing selected on the map; `false` when there is none to delete. */
  deleteThing(): boolean
  /** The widget the game runs in. It keeps every key that reaches it. */
  game(): Gtk.Widget | null
  /** A test run is on. */
  running(): boolean
}

/**
 * Bind {@link WINDOW_SHORTCUTS} and the mouse back button.
 *
 * Every key is bound twice: in the bubble phase, where the focused widget
 * answers first, and in the capture phase for the one case where the game
 * has the focus and would keep a key that is the window's. Each handler
 * reports whether it did anything, so an unused key travels on. A dialog that
 * has no use for a key lets it fall through to the window, so under an open one
 * only the way back is heard: the map behind it is not what somebody types at.
 */
export function installWindowShortcuts(window: Adw.ApplicationWindow, host: WindowShortcutsHost): void {
  dropHiddenFocus(window)
  const back = onePerPress(window, [Gdk.KEY_Left], () => host.performBack())
  const esc = onePerPress(window, [Gdk.KEY_Escape], () => host.performBack(true))
  const pause = onePerPress(window, [Gdk.KEY_p, Gdk.KEY_P], () => host.running() && host.togglePause())
  const gameHasFocus = (): boolean => {
    const game = host.game()
    const focus = window.get_focus()
    return !!game && !!focus && (focus === game || focus.is_ancestor(game))
  }

  // Beside the map the key belongs to a text or a list, even where that has no use for it.
  const del = () => !host.running() && (gameHasFocus() || !window.get_focus()) && host.deleteThing()

  const fromGame = new Gtk.ShortcutController()
  fromGame.set_propagation_phase(Gtk.PropagationPhase.CAPTURE)
  const fromEverywhere = new Gtk.ShortcutController()
  fromEverywhere.set_propagation_phase(Gtk.PropagationPhase.BUBBLE)

  for (const [detailed, keys] of WINDOW_SHORTCUTS) {
    const [, name, target] = Gio.Action.parse_detailed_name(detailed)
    // Not `window.activate_action`: a `Gtk.ApplicationWindow` is a
    // `Gio.ActionGroup` too, GJS picks that method, and it finds no `win.` name.
    for (const key of keys) {
      const perform = { 'win.back': key === 'Escape' ? esc : back, 'win.pause': pause, 'win.delete-placement': del }[
        name
      ]
      const action = perform ? Gtk.CallbackAction.new(() => perform()) : Gtk.NamedAction.new(name)
      const isHeard = () => name === 'win.back' || !window.get_visible_dialog()
      const trigger = Gtk.ShortcutTrigger.parse_string(key)
      if (!trigger) {
        console.warn(`[window-shortcuts] "${key}" is not a parseable accelerator`)
        continue
      }
      const unlessCovered = Gtk.CallbackAction.new(
        () => isHeard() && action.activate(Gtk.ShortcutActionFlags.EXCLUSIVE, window, target),
      )
      fromEverywhere.add_shortcut(new Gtk.Shortcut({ trigger, action: unlessCovered }))
      const unlessTheGameKeepsIt = Gtk.CallbackAction.new(
        () =>
          isHeard() &&
          gameHasFocus() &&
          takenFromGame(name, host.running()) &&
          action.activate(Gtk.ShortcutActionFlags.EXCLUSIVE, window, target),
      )
      fromGame.add_shortcut(new Gtk.Shortcut({ trigger, action: unlessTheGameKeepsIt }))
    }
  }
  window.add_controller(fromGame)
  window.add_controller(fromEverywhere)

  // The mouse back button is a button press, not an accelerator, so it
  // needs its own gesture. `button: 8` is X11/Wayland's "back"; GTK has
  // no named constant for it.
  const mouseBack = new Gtk.GestureClick()
  mouseBack.set_button(8)
  mouseBack.set_propagation_phase(Gtk.PropagationPhase.BUBBLE)
  mouseBack.connect('pressed', () => void host.performBack())
  window.add_controller(mouseBack)
}

/**
 * A panel that comes back after a test run can give the focus to a widget that
 * is not shown, and then no key below reaches the window. Looked at once GTK is
 * done moving it.
 */
function dropHiddenFocus(window: Gtk.Window): void {
  const hidden = () => window.get_focus()?.get_mapped() === false
  window.connect('notify::focus-widget', () => {
    if (!hidden()) return
    GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      if (hidden()) window.set_focus(null)
      return GLib.SOURCE_REMOVE
    })
  })
}
