import type Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import Gio from '@girs/gio-2.0'
import Gtk from '@girs/gtk-4.0'

import { isMapLetter, takenFromGame, WINDOW_SHORTCUTS } from '../actions/accels.ts'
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
  /** The page of the map is open, and not the World or the Library over it. */
  onMapPage(): boolean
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
 * For the same reason the letters of the map ({@link isMapLetter}) are not heard
 * on another page, or from an open popover: nobody would see what they did.
 */
export function installWindowShortcuts(window: Adw.ApplicationWindow, host: WindowShortcutsHost): void {
  const back = onePerPress(window, [Gdk.KEY_Left], () => host.performBack())
  const esc = onePerPress(window, [Gdk.KEY_Escape], () => host.performBack(true))
  const pause = onePerPress(window, [Gdk.KEY_p, Gdk.KEY_P], () => host.togglePause())
  const gameHasFocus = (): boolean => {
    const game = host.game()
    const focus = window.get_focus()
    return !!game && !!focus && (focus === game || focus.is_ancestor(game))
  }

  // A popover is a surface of its own.
  const isInPopover = (): boolean => (window.get_focus()?.get_native() ?? window) !== window
  const mapHears = (): boolean => host.onMapPage() && !isInPopover()

  // Beside the map the key belongs to a text or a list, even where that has no use for it.
  const del = () => host.onMapPage() && !host.running() && (gameHasFocus() || !window.get_focus()) && host.deleteThing()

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
      const isHeard = () => name === 'win.back' || (!window.get_visible_dialog() && (!isMapLetter(name) || mapHears()))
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
