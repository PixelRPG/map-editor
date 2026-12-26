import type Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'

export interface KeyboardPlaceHost {
  /** The page that is open. The one before may still be on its way out. */
  page(): Gtk.Widget | null
  /** Where the keyboard goes there when the place it was at is gone. */
  home(): Gtk.Widget | null
  /** A test run is on, and `RunFocus` says who has the keys. */
  running(): boolean
}

/**
 * Whoever works with the keyboard always has a place on the page. A panel that
 * opens, a page that changes or a row that goes takes the focus with it, or
 * leaves it on something that is not shown, and then no key reaches the window
 * and the next Tab begins at the top.
 *
 * It goes back to where the last key was pressed, or to the page's own place.
 * Somebody with a mouse or a finger has no use for that: a field would open the
 * keyboard of a phone. And after words nothing is reached: a letter typed too
 * much must not press a button.
 */
export function keepKeyboardPlace(window: Adw.ApplicationWindow, host: KeyboardPlaceHost): void {
  let usesKeys = false
  let before: Gtk.Widget | null = null
  let isLooking = false

  const keys = new Gtk.EventControllerKey({ propagationPhase: Gtk.PropagationPhase.CAPTURE })
  keys.connect('key-pressed', () => {
    usesKeys = true
    before = window.get_focus()
    return false
  })
  window.add_controller(keys)
  const press = new Gtk.GestureClick({ button: 0, propagationPhase: Gtk.PropagationPhase.CAPTURE })
  press.connect('pressed', () => {
    usesKeys = false
    before = null
  })
  window.add_controller(press)

  const isOnPage = (widget: Gtk.Widget) => {
    const page = host.page()
    return widget.get_mapped() && !!page && widget.is_ancestor(page)
  }
  const isLost = () => !window.get_focus()?.get_mapped()
  const findPlace = () => {
    if (!isLost()) return
    if (usesKeys && !host.running() && !window.get_visible_dialog() && !(before instanceof Gtk.Text)) {
      const place = before && isOnPage(before) ? before : host.home()
      if (place?.get_mapped() && (place.grab_focus() || place.child_focus(Gtk.DirectionType.TAB_FORWARD))) {
        window.set_focus_visible(true)
        return
      }
    }
    if (window.get_focus()) window.set_focus(null)
  }
  window.connect('notify::focus-widget', () => {
    if (isLooking || !isLost()) return
    isLooking = true
    // Once GTK is done moving it.
    GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      isLooking = false
      findPlace()
      return GLib.SOURCE_REMOVE
    })
  })
}
