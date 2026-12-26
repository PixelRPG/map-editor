import type Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import type Gtk from '@girs/gtk-4.0'

import { signalsOf } from '../../utils/discard.ts'
import { whenShown } from '../../utils/when-shown.ts'

/**
 * Open a dialog that asks for some words: `field` has the keyboard from the
 * start and its text is marked, so whatever is typed is the answer. A dialog
 * gives the keyboard to its blue button else, where the typing goes nowhere
 * and a space presses it. Grabbing the focus after `present` is too early: the
 * field is not on screen yet and loses it again.
 *
 * A list that closes on the way here ("New…" in a row) gives the keyboard back
 * once more after that, and it lands on the first button. So it is asked again
 * when the field is on screen, before the next frame: until then a letter is
 * lost and a space presses "Cancel".
 */
export function presentWithField(dialog: Adw.Dialog, field: Gtk.Entry | Adw.EntryRow, parent: Gtk.Widget): void {
  dialog.set_focus(field.get_delegate() as unknown as Gtk.Widget)
  dialog.present(parent)
  field.select_region(0, -1)
  const takeKeyboard = () => {
    if (hasKeyboard(field)) return
    field.grab_focus()
    field.select_region(0, -1)
  }
  whenShown(field, takeKeyboard, GLib.PRIORITY_HIGH_IDLE)
}

/**
 * The keyboard is on `widget` once `page` has been pushed: the push is still running when `shown`
 * fires, and a grab during it lands nowhere. Whoever types before that has the field already, and
 * a second grab would mark their letters, so that the next one replaces them.
 */
export function focusWhenPushed(page: Adw.NavigationPage, widget: Gtk.Widget): void {
  signalsOf(page).connect(page, 'shown', () => {
    GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
      if (!hasKeyboard(widget)) widget.grab_focus()
      return GLib.SOURCE_REMOVE
    })
  })
}

function hasKeyboard(widget: Gtk.Widget): boolean {
  const focus = widget.get_root()?.get_focus()
  return !!focus && (focus === widget || focus.is_ancestor(widget))
}
