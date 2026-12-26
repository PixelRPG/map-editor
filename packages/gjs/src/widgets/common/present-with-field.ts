import type Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import type Gtk from '@girs/gtk-4.0'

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
    const focus = field.get_root()?.get_focus()
    if (focus && (focus === field || focus.is_ancestor(field))) return
    field.grab_focus()
    field.select_region(0, -1)
  }
  whenShown(field, takeKeyboard, GLib.PRIORITY_HIGH_IDLE)
}
